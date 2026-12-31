let frozen = null;

export function now() {
  if (frozen) return new Date(frozen.getTime());
  if (process.env.KEEP_NOW) return new Date(process.env.KEEP_NOW);
  return new Date();
}

export function setNow(value) {
  frozen = value ? new Date(value) : null;
}

export function isoNow() {
  return now().toISOString();
}
