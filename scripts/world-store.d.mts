export { deserialize, serialize } from 'node:v8'
export function shared<T>(dir: string, key: string, make: () => T): Uint8Array
