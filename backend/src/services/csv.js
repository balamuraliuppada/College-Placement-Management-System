export function csv(value) {
  const string = String(value ?? '');
  const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(string) ? "'" + string : string;
  return '"' + safe.replaceAll('"', '""') + '"';
}
