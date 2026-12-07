import { atom } from '../../vanilla.js'
import type {
  Atom,
  Getter,
  PrimitiveAtom,
  SetStateAction,
  Setter,
  WritableAtom,
} from '../../vanilla.js'

const getCached = <T>(c: () => T, m: WeakMap<object, unknown>, k: object): T =>
  (m.has(k) ? m : m.set(k, c())).get(k) as T
const cache1 = new WeakMap<object, unknown>()
const memo3 = <T>(
  create: () => T,
  dep1: object,
  dep2: object,
  dep3: object,
): T => {
  const cache2 = getCached(() => new WeakMap<object, unknown>(), cache1, dep1)
  const cache3 = getCached(() => new WeakMap<object, unknown>(), cache2, dep2)
  return getCached(create, cache3, dep3)
}
const cacheKeyForEmptyKeyExtractor = {}

const isWritable = <Value, Args extends unknown[], Result>(
  atom: Atom<Value> | WritableAtom<Value, Args, Result>,
): atom is WritableAtom<Value, Args, Result> =>
  !!(atom as WritableAtom<Value, Args, Result>).write

const isFunction = <T>(x: T): x is T & ((...args: never[]) => unknown) =>
  typeof x === 'function'

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const shallowEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) {
    return true
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length &&
      a.every((value, index) => Object.is(value, b[index]))
    )
  }
  if (!isPlainObject(a) || !isPlainObject(b)) {
    return false
  }
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.is(a[key], b[key]))
  )
}

type SplitAtomAction<Item> =
  | { type: 'remove'; atom: PrimitiveAtom<Item> }
  | {
      type: 'insert'
      value: Item
      before?: PrimitiveAtom<Item>
    }
  | {
      type: 'move'
      atom: PrimitiveAtom<Item>
      before?: PrimitiveAtom<Item>
    }

export function splitAtom<Item, Key>(
  arrAtom: WritableAtom<Item[], [Item[]], void>,
  keyExtractor?: (item: Item) => Key,
  areEqual?: (prev: Item, next: Item) => boolean,
): WritableAtom<PrimitiveAtom<Item>[], [SplitAtomAction<Item>], void>

export function splitAtom<Item, Key>(
  arrAtom: Atom<Item[]>,
  keyExtractor?: (item: Item) => Key,
  areEqual?: (prev: Item, next: Item) => boolean,
): Atom<Atom<Item>[]>

export function splitAtom<Item, Key>(
  arrAtom: WritableAtom<Item[], [Item[]], void> | Atom<Item[]>,
  keyExtractor?: (item: Item) => Key,
  areEqual: (prev: Item, next: Item) => boolean = shallowEqual,
) {
  return memo3(
    () => {
      type ItemAtom = PrimitiveAtom<Item> | Atom<Item>
      type Mapping = {
        arr: Item[]
        atomList: ItemAtom[]
        keyList: Key[]
        atomMap: Map<Key, ItemAtom>
      }
      const mappingCache = new WeakMap<Item[], Mapping>()
      const getMapping = (arr: Item[], prev?: Item[]) => {
        let mapping = mappingCache.get(arr)
        if (mapping) {
          return mapping
        }
        const prevMapping = prev && mappingCache.get(prev)
        const atomList: Atom<Item>[] = []
        const keyList: Key[] = []
        const atomMap = new Map<Key, ItemAtom>()
        arr.forEach((item, index) => {
          const key = keyExtractor
            ? keyExtractor(item)
            : (index as unknown as Key)
          keyList[index] = key
          const cachedAtom = prevMapping?.atomMap.get(key)
          if (cachedAtom) {
            atomList[index] = cachedAtom
            atomMap.set(key, cachedAtom)
            return
          }
          let prevItem: Item | undefined
          let hasPrevItem = false
          const read = (get: Getter) => {
            const prev = get(mappingAtom) as Mapping | undefined
            const currArr = get(arrAtom)
            const mapping = getMapping(currArr, prev?.arr)
            const index = mapping.keyList.indexOf(key)
            if (index < 0 || index >= currArr.length) {
              // returning a stale value to avoid errors for use cases such as react-spring
              if (hasPrevItem) {
                return prevItem as Item
              }
              throw new Error('splitAtom: index out of bounds for read')
            }
            const nextItem = currArr[index]!
            if (hasPrevItem && areEqual(prevItem as Item, nextItem)) {
              return prevItem as Item
            }
            prevItem = nextItem
            hasPrevItem = true
            return nextItem
          }
          const write = (
            get: Getter,
            set: Setter,
            update: SetStateAction<Item>,
          ) => {
            const prev = get(mappingAtom) as Mapping | undefined
            const arr = get(arrAtom)
            const mapping = getMapping(arr, prev?.arr)
            const index = mapping.keyList.indexOf(key)
            if (index < 0 || index >= arr.length) {
              throw new Error('splitAtom: index out of bounds for write')
            }
            const nextItem = isFunction(update)
              ? (update as (prev: Item) => Item)(arr[index]!)
              : update
            if (!Object.is(arr[index], nextItem)) {
              set(arrAtom as WritableAtom<Item[], [Item[]], void>, [
                ...arr.slice(0, index),
                nextItem,
                ...arr.slice(index + 1),
              ])
            }
          }
          const itemAtom = isWritable(arrAtom) ? atom(read, write) : atom(read)
          atomList[index] = itemAtom
          atomMap.set(key, itemAtom)
        })
        if (
          prevMapping &&
          prevMapping.keyList.length === keyList.length &&
          prevMapping.keyList.every((x, i) => Object.is(x, keyList[i]))
        ) {
          // not changed
          mapping = prevMapping
        } else {
          mapping = { arr, atomList, keyList, atomMap }
        }
        mappingCache.set(arr, mapping)
        return mapping
      }
      const mappingAtom: Atom<Mapping> & {
        init?: undefined
      } = atom((get) => {
        const prev = get(mappingAtom) as Mapping | undefined
        const arr = get(arrAtom)
        const mapping = getMapping(arr, prev?.arr)
        return mapping
      })

      if (process.env.NODE_ENV !== 'production') {
        mappingAtom.debugPrivate = true
      }

      // HACK to read mapping atom before initialization
      mappingAtom.init = undefined
      const splittedAtom = isWritable(arrAtom)
        ? atom(
            (get) => get(mappingAtom).atomList,
            (get, set, action: SplitAtomAction<Item>) => {
              switch (action.type) {
                case 'remove': {
                  const index = get(splittedAtom).indexOf(action.atom)
                  if (index >= 0) {
                    const arr = get(arrAtom)
                    set(arrAtom as WritableAtom<Item[], [Item[]], void>, [
                      ...arr.slice(0, index),
                      ...arr.slice(index + 1),
                    ])
                  }
                  break
                }
                case 'insert': {
                  const index = action.before
                    ? get(splittedAtom).indexOf(action.before)
                    : get(splittedAtom).length
                  if (index >= 0) {
                    const arr = get(arrAtom)
                    set(arrAtom as WritableAtom<Item[], [Item[]], void>, [
                      ...arr.slice(0, index),
                      action.value,
                      ...arr.slice(index),
                    ])
                  }
                  break
                }
                case 'move': {
                  const index1 = get(splittedAtom).indexOf(action.atom)
                  const index2 = action.before
                    ? get(splittedAtom).indexOf(action.before)
                    : get(splittedAtom).length
                  if (index1 >= 0 && index2 >= 0) {
                    const arr = get(arrAtom)
                    if (index1 < index2) {
                      set(arrAtom as WritableAtom<Item[], [Item[]], void>, [
                        ...arr.slice(0, index1),
                        ...arr.slice(index1 + 1, index2),
                        arr[index1]!,
                        ...arr.slice(index2),
                      ])
                    } else {
                      set(arrAtom as WritableAtom<Item[], [Item[]], void>, [
                        ...arr.slice(0, index2),
                        arr[index1]!,
                        ...arr.slice(index2, index1),
                        ...arr.slice(index1 + 1),
                      ])
                    }
                  }
                  break
                }
              }
            },
          )
        : atom((get) => get(mappingAtom).atomList) // read-only atom
      return splittedAtom
    },
    arrAtom,
    keyExtractor || cacheKeyForEmptyKeyExtractor,
    areEqual,
  )
}
