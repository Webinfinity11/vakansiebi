/** A name both pages of a shared-element transition agree on, safe as a CSS identifier. */
export function transitionName(kind: 'blog-cover' | 'company-logo', id: string) {
  let key = id;
  try {
    key = decodeURIComponent(id);
  } catch {
    /* Not an encoded address: use it as it is. */
  }
  return `${kind}-${encodeURIComponent(key).replace(/[^A-Za-z0-9_-]/g, '_')}`;
}
