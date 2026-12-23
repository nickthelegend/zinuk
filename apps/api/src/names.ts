/** Zinuk was called Juno until Dec 23 2026: a setting under its old name still counts, unless the new one is there too. */
for (const [name, value] of Object.entries(process.env)) {
  if (name.startsWith("JUNO_")) process.env[`ZINUK_${name.slice(5)}`] ??= value;
}
