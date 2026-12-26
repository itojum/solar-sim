// Efficiency levels I to X measure how far a workplace runs without people.
// Other fields keep five generations. Coefficients elsewhere are written for
// that older 1 to 5 scale, on which level V sits at 4 and level X at 5.
export const maxEfficiency = 10
const grades = [1, 1, 1.75, 2.5, 3.25, 4, 4.2, 4.4, 4.6, 4.8, 5]
export const efficiencyGrade = (level: number) => grades[level]
// Efficiency expected of a site whose other fields are at generation 1 to 5.
export const matchingEfficiency = [0, 1, 2, 3, 5, 8]
// Generation of the other fields an efficiency level belongs to.
export const efficiencyEra = [1, 1, 2, 3, 3, 4, 4, 5, 5, 5, 5]
const numerals = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ']
export const efficiencyLabel = (level: number) => '効率レベル' + numerals[level]
export const efficiencyNumeral = (level: number) => numerals[level]
