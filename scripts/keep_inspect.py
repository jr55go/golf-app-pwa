#!/usr/bin/env python3
"""Parse host, Docker, and Tailscale state for Keep setup. Reads JSON from stdin."""

from __future__ import annotations

import json
import re
import sys
from urllib.parse import urlparse

PORT_RE = re.compile(r":(\d+)$")
RANGE_RE = re.compile(r"^(\d+)-(\d+)$")
MAX_RANGE = 1024


def die(message: str) -> None:
    raise SystemExit(message)


def read_stdin() -> str:
    return sys.stdin.read()


def load_json_stdin():
    raw = read_stdin().strip()
    if raw == "":
        die("empty JSON input")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        die(f"malformed JSON: {exc}")
    return data


def expand_port_token(token: str) -> list[int]:
    token = str(token).strip()
    if not token:
        return []
    match = RANGE_RE.match(token)
    if match:
        start = int(match.group(1))
        end = int(match.group(2))
        if start > end or start < 1 or end > 65535:
            die(f"invalid port range {token}")
        if end - start + 1 > MAX_RANGE:
            die(f"port range {token} is too large to verify safely")
        return list(range(start, end + 1))
    if not token.isdigit():
        die(f"invalid port token {token}")
    port = int(token)
    if port < 1 or port > 65535:
        die(f"invalid port {port}")
    return [port]


def unique_sorted(ports) -> list[int]:
    return sorted({int(p) for p in ports})


def parse_listen(text: str) -> list[int]:
    ports = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 4:
            continue
        local = parts[3]
        match = PORT_RE.search(local)
        if match:
            ports.append(int(match.group(1)))
            continue
        if local.isdigit():
            ports.append(int(local))
    return unique_sorted(ports)


def parse_docker_ps(text: str) -> list[int]:
    ports = []
    for match in re.finditer(r":(\d+(?:-\d+)?)->", text):
        ports.extend(expand_port_token(match.group(1)))
    for match in re.finditer(r"(?:^|[\s,])(\d+(?:-\d+)?)->", text):
        ports.extend(expand_port_token(match.group(1)))
    return unique_sorted(ports)


def ports_from_bindings(bindings) -> list[int]:
    ports = []
    if not bindings:
        return ports
    if not isinstance(bindings, dict):
        die("malformed Docker port bindings")
    for entries in bindings.values():
        if not entries:
            continue
        if not isinstance(entries, list):
            die("malformed Docker port binding entries")
        for entry in entries:
            if not isinstance(entry, dict):
                die("malformed Docker port binding")
            host_port = entry.get("HostPort")
            if host_port:
                ports.extend(expand_port_token(str(host_port)))
    return ports


def parse_docker_inspect(data) -> dict:
    if data is None:
        data = []
    if not isinstance(data, list):
        die("docker inspect output was not a list")
    ports = []
    ours = []
    for container in data:
        if not isinstance(container, dict):
            die("malformed docker inspect container")
        name = str(container.get("Name") or "").lstrip("/")
        host = container.get("HostConfig") or {}
        net = container.get("NetworkSettings") or {}
        if host and not isinstance(host, dict):
            die("malformed HostConfig")
        if net and not isinstance(net, dict):
            die("malformed NetworkSettings")
        published = []
        published.extend(ports_from_bindings(host.get("PortBindings")))
        published.extend(ports_from_bindings(net.get("Ports")))
        if host.get("PublishAllPorts") and not published:
            die(f"container {name or container.get('Id')} publishes all ports, but the host ports could not be verified")
        ports.extend(published)
        if name == "keep-accountability":
            ours.extend(published)
    return {"ports": unique_sorted(ports), "keepPorts": unique_sorted(ours)}


def backend_port(target: str) -> int | None:
    if not target or not isinstance(target, str):
        return None
    value = target.strip()
    if value.isdigit():
        return int(value)
    parsed = urlparse(value if "://" in value else f"//{value}", scheme="http")
    if parsed.port:
        return parsed.port
    host = parsed.hostname or ""
    if host and parsed.scheme in {"http", "https", "tcp"} and parsed.port is None:
        return None
    match = re.search(r":(\d+)(?:/|$)", value)
    if match:
        return int(match.group(1))
    return None


def collect_serve(cfg, https_ports, backend_ports, handlers_by_port) -> None:
    if cfg is None:
        return
    if not isinstance(cfg, dict):
        die("malformed serve config")
    tcp = cfg.get("TCP") or {}
    if tcp and not isinstance(tcp, dict):
        die("malformed TCP serve config")
    for key, entry in tcp.items():
        port = int(key)
        https_ports.add(port)
        handlers_by_port.setdefault(port, [])
        if isinstance(entry, dict) and entry.get("TCPForward"):
            target = entry.get("TCPForward")
            handlers_by_port[port].append({"path": "", "proxy": "", "tcpForward": target, "kind": "tcp"})
            backend = backend_port(str(target))
            if backend:
                backend_ports.add(backend)
        elif isinstance(entry, dict) and (entry.get("HTTPS") or entry.get("HTTP")):
            handlers_by_port[port].append({"path": "", "proxy": "", "tcpForward": "", "kind": "web-listener"})
    web = cfg.get("Web") or {}
    if web and not isinstance(web, dict):
        die("malformed Web serve config")
    for hostport, entry in web.items():
        if ":" not in str(hostport):
            die(f"malformed serve hostport {hostport}")
        port = int(str(hostport).rsplit(":", 1)[1])
        https_ports.add(port)
        handlers = (entry or {}).get("Handlers") if isinstance(entry, dict) else None
        if handlers is None:
            handlers_by_port.setdefault(port, [])
            continue
        if not isinstance(handlers, dict):
            die("malformed serve handlers")
        for path, handler in handlers.items():
            handler = handler or {}
            if not isinstance(handler, dict):
                die("malformed serve handler")
            proxy = handler.get("Proxy") or ""
            handlers_by_port.setdefault(port, []).append(
                {"path": path, "proxy": proxy, "tcpForward": "", "kind": "web"}
            )
            backend = backend_port(proxy)
            if backend:
                backend_ports.add(backend)


def parse_serve(data) -> dict:
    if data is None:
        data = {}
    if not isinstance(data, dict):
        die("serve status was not an object")
    https_ports: set[int] = set()
    backend_ports: set[int] = set()
    handlers_by_port: dict[int, list] = {}
    collect_serve(data, https_ports, backend_ports, handlers_by_port)
    foreground = data.get("Foreground") or {}
    if foreground and not isinstance(foreground, dict):
        die("malformed Foreground serve config")
    for session in foreground.values():
        collect_serve(session or {}, https_ports, backend_ports, handlers_by_port)
    return {
        "servePorts": unique_sorted(https_ports),
        "backendPorts": unique_sorted(backend_ports),
        "handlers": {str(port): handlers_by_port.get(port, []) for port in unique_sorted(handlers_by_port)},
    }


def parse_dns(data) -> str:
    if not isinstance(data, dict):
        die("tailscale status was not an object")
    name = ((data.get("Self") or {}).get("DNSName") or "").rstrip(".")
    if not name:
        die("Tailscale DNS name is empty")
    return name


def main() -> None:
    if len(sys.argv) != 2:
        die("usage: keep_inspect.py listen|docker-ps|docker-inspect|serve|dns")
    command = sys.argv[1]
    if command == "listen":
        print(" ".join(str(p) for p in parse_listen(read_stdin())))
        return
    if command == "docker-ps":
        print(" ".join(str(p) for p in parse_docker_ps(read_stdin())))
        return
    if command == "docker-inspect":
        print(json.dumps(parse_docker_inspect(load_json_stdin())))
        return
    if command == "serve":
        print(json.dumps(parse_serve(load_json_stdin())))
        return
    if command == "dns":
        print(parse_dns(load_json_stdin()))
        return
    die(f"unknown command {command}")


if __name__ == "__main__":
    main()
