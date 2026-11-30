// Math helpers that only tests use (production keeps its math in MathUtils).

export function getRandomInt(min: number, max: number): number {
    // Ensure min and max are integers
    min = Math.ceil(min);
    max = Math.floor(max);
    // Generate random integer in the range [min, max)
    return Math.floor(Math.random() * (max - min)) + min;
}

export function isNumberInRange(number: number, start: number, end: number): boolean {
    return number >= Math.min(start, end) && number <= Math.max(start, end);
}

export function radiansToDegrees(radians: number): number {
    return radians * (180 / Math.PI);
}
