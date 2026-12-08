// Pure (no PIXI / DOM): the aphorism lines shown on transition cards (#117). Each list is a plain text file under
// public/text/, one line each, so it can be edited without touching code; this parses it and picks lines.

/** The lines of an aphorism file: trimmed, with blank lines and `#` comment lines dropped. */
export function parseAphorisms(text: string): string[] {
    const lines: string[] = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.length > 0 && !line.startsWith('#')) lines.push(line);
    }
    return lines;
}

/**
 * Picks lines at random, never the same one twice in a row, from the loaded lines or (until they load, or if the
 * file is missing or empty) the built-in fallback, so a card always has a line.
 */
export class AphorismDeck {
    private lines: readonly string[] = [];
    private last = -1;

    constructor(private readonly fallback: readonly string[]) {}

    /** Replaces the lines (e.g. once the file has loaded); an empty list keeps the fallback. */
    setLines(lines: readonly string[]): void {
        this.lines = lines;
        this.last = -1;
    }

    /** The pool `next()` draws from. */
    get pool(): readonly string[] {
        return this.lines.length > 0 ? this.lines : this.fallback;
    }

    /** A random line (`random` returns 0..1), never the previous one when there is a choice. */
    next(random: () => number): string {
        const pool = this.pool;
        if (pool.length === 0) return '';
        let i = Math.min(pool.length - 1, Math.floor(random() * pool.length));
        if (pool.length > 1 && i === this.last) i = (i + 1) % pool.length;
        this.last = i;
        return pool[i];
    }
}
