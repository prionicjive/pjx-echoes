export class MathUtils {
    static getRandomFloat(min: number, max: number): number {
        return Math.random() * (max - min) + min;
    }

    static degreesToRadians(degrees: number): number {
        return degrees * (Math.PI / 180);
    }

    static getRandomAngleInSpread(angle: number, spreadAmount: number): number {
        return angle + MathUtils.getRandomFloat(-spreadAmount / 2, spreadAmount / 2);
    }
}
