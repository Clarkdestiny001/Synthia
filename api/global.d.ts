// Vercel's Edge and Node runtimes both expose process.env at runtime; this
// is just the minimal type shim so it checks cleanly here without adding
// @types/node as a dependency for one property.
declare const process: {
  env: Record < string,
  string | undefined > ;
};