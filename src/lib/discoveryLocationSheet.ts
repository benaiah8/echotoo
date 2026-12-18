/**
 * One location sheet for Home, People, and the Home filter sheet.
 * Opening it from Filters hides that sheet so the two do not stack.
 */

type Listener = () => void;

let open = false;
let coverFilters = false;
const filterClosers: Array<() => void> = [];
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function discoveryLocationSheetIsOpen(): boolean {
  return open;
}

export function discoveryLocationSheetCoversFilters(): boolean {
  return open && coverFilters;
}

export function subscribeDiscoveryLocationSheet(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openDiscoveryLocationSheet(options?: { coverFilters?: boolean }): void {
  coverFilters = options?.coverFilters === true;
  open = true;
  emit();
}

/**
 * The open filter sheet registers last. Closing Location calls that closer,
 * so People or Home returns to the page instead of showing Filters again.
 */
export function registerDiscoveryLocationFiltersCloser(close: () => void): () => void {
  filterClosers.push(close);
  return () => {
    const index = filterClosers.lastIndexOf(close);
    if (index >= 0) filterClosers.splice(index, 1);
  };
}

export function closeDiscoveryLocationSheet(): void {
  if (!open && !coverFilters) return;
  const coveredFilters = coverFilters;
  open = false;
  coverFilters = false;
  if (coveredFilters) filterClosers[filterClosers.length - 1]?.();
  emit();
}
