// Names are compared in lower case: macOS and Windows open ".SSH" as ".ssh".
const PRIVATE_DIRECTORIES = new Set([
  ".aws",
  ".azure",
  ".docker",
  ".git",
  ".gnupg",
  ".kube",
  ".paseo",
  ".password-store",
  ".secrets",
  ".ssh",
  "keychains",
  "secrets",
]);
// A worktree can live below ~/.paseo, so that name alone does not rule out a root.
const PRIVATE_ROOTS = new Set(
  [...PRIVATE_DIRECTORIES].filter((name) => name !== ".paseo"),
);
const PRIVATE_FILES = new Set([
  ".credentials.json",
  ".dockercfg",
  ".git-credentials",
  ".htpasswd",
  ".my.cnf",
  ".netrc",
  ".npmrc",
  ".pgpass",
  ".pypirc",
  ".vault-token",
  ".yarnrc.yml",
  "_netrc",
  "auth.json",
  "cookies",
  "daemon-keypair.json",
  "hosts.yml",
  "kubeconfig",
  "login data",
  "shadow",
]);
const PRIVATE_PATTERNS = [
  /^\.env(rc)?$|^\.env\.(?!(example|sample|template)$)|\.env$/,
  /^id_[a-z0-9_-]+$/,
  /\.(age|asc|gpg|jks|kdbx?|key|keystore|ovpn|p12|p8|pem|pfx|ppk|tfstate|tfvars)$/,
  /\.tfstate\.backup$|\.tfvars\.json$/,
  /^\..*_history$/,
  /^service[-_]?account.*\.json$/,
  /(^|[._-])(credentials?|pass|passwd|passwords?|secrets?|token)(\.(cfg|conf|env|ini|json|toml|txt|ya?ml))?$/,
];

export function isPrivate(name: string, directory: boolean) {
  const key = name.toLowerCase();
  return directory
    ? PRIVATE_DIRECTORIES.has(key)
    : PRIVATE_FILES.has(key) ||
        PRIVATE_PATTERNS.some((pattern) => pattern.test(key));
}
export function isPrivateRoot(segments: readonly string[]) {
  return segments.some((name) => PRIVATE_ROOTS.has(name.toLowerCase()));
}
export function holdsPrivateKey(text: string) {
  return /-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----/.test(text);
}
