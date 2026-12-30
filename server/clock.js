let frozen = null;

export function now() {
  return frozen ? new Date(frozen.getTime()) : new Date();
}

export function setNow(value) {
  frozen = value ? new Date(value) : null;
}

export function isoNow() {
  return now().toISOString();
}
