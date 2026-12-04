// lodash ships no types and @types/lodash isn't installed (adding it rewrote
// most of yarn.lock); these are the only functions the panel imports.

declare module "lodash" {
  export type DebouncedFunc<F extends (...args: any[]) => any> = ((...args: Parameters<F>) => ReturnType<F> | undefined) & {
    cancel(): void
    flush(): ReturnType<F> | undefined
  }

  export function debounce<F extends (...args: any[]) => any>(
    fn: F,
    wait?: number,
    options?: { leading?: boolean; trailing?: boolean; maxWait?: number }
  ): DebouncedFunc<F>
}

declare module "lodash/debounce" {
  import { debounce } from "lodash"
  export default debounce
}

declare module "lodash/get" {
  export default function get(object: unknown, path: string | readonly (string | number)[], defaultValue?: unknown): any
}

declare module "lodash/set" {
  export default function set<T extends object>(object: T, path: string | readonly (string | number)[], value: unknown): T
}

declare module "lodash/isEqual" {
  export default function isEqual(value: unknown, other: unknown): boolean
}
