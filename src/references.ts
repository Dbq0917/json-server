import inflection from 'inflection'

import type { Data, Item } from './service.ts'

export type Reference = {
  /** Collection (resource name) that owns the referencing row. */
  collection: string
  /** The referencing row, kept as a live reference to the data tree. */
  item: Item
  /** Foreign-key field on the row, e.g. `postId`. */
  foreignKey: string
  /** Target collection name resolved from the foreign-key convention. */
  target: string
}

const FOREIGN_KEY_SUFFIX = 'Id'

/**
 * Resolve a conventional foreign-key field (`postId`) to its target
 * collection name (`posts`), following the same singular/plural convention
 * used by `_embed`.
 */
export function targetCollectionName(foreignKey: string): string | undefined {
  if (!foreignKey.endsWith(FOREIGN_KEY_SUFFIX) || foreignKey.length === FOREIGN_KEY_SUFFIX.length) {
    return undefined
  }

  const singularName = foreignKey.slice(0, -FOREIGN_KEY_SUFFIX.length)
  return inflection.pluralize(singularName)
}

function referenceKey(collection: string, id: unknown): string {
  // Stringify both sides so legacy numeric ids/foreign keys still match the
  // string ids produced by the read migration and route parameters.
  return `${collection}\u0000${String(id)}`
}

/**
 * Reverse reference index: for every conventional `*Id` field in every array
 * collection, records the exact rows pointing at a target `(collection, id)`.
 *
 * Rows whose foreign key is `null` or missing are intentionally not indexed,
 * so historical empty references can never be picked up by a deletion.
 */
export class ReferenceIndex {
  #references = new Map<string, Reference[]>()

  constructor(data: Data) {
    this.build(data)
  }

  build(data: Data): this {
    this.#references.clear()

    for (const [collection, rows] of Object.entries(data)) {
      if (!Array.isArray(rows)) {
        continue
      }

      for (const item of rows) {
        for (const foreignKey of Object.keys(item)) {
          const target = targetCollectionName(foreignKey)
          if (target === undefined) {
            continue
          }

          const foreignId = item[foreignKey]
          if (foreignId === null || foreignId === undefined) {
            continue
          }

          const key = referenceKey(target, foreignId)
          const references = this.#references.get(key) ?? []
          references.push({ collection, item, foreignKey, target })
          this.#references.set(key, references)
        }
      }
    }

    return this
  }

  /** All references pointing exactly at `(collection, id)`. */
  referencesTo(collection: string, id: string | number): Reference[] {
    return this.#references.get(referenceKey(collection, id)) ?? []
  }
}
