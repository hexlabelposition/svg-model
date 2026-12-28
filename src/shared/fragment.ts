/** The ids that the fragment of a URL, without `#`, may mean. */
export function fragmentIds(fragment: string): string[] {
  try {
    const decoded = decodeURIComponent(fragment);
    return decoded === fragment ? [fragment] : [fragment, decoded];
  } catch {
    // Not valid percent-encoding, so it means what is written.
    return [fragment];
  }
}
