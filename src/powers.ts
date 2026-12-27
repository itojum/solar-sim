// V8 in Node 22 and 24 rounds general exponentiation differently. Even a
// one-ulp change during world generation can change later market decisions.
// The simulation uses nonnegative bases and finite real exponents here.
export function realPower(base: number, exponent: number) {
  if (exponent === 0 || base === 1) return 1
  if (exponent === 1) return base
  if (base === 0) return exponent > 0 ? 0 : Infinity
  return Math.exp(exponent * Math.log(base))
}

export const cube = (x: number) => x * x * x
export const fourthPower = (x: number) => x * x * (x * x)
export const threeHalves = (x: number) => x * Math.sqrt(x)
