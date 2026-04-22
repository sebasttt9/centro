export function deduplicateInitials(value: string): string {
    const normalized = String(value || '').trim().toUpperCase();
    if (!normalized) {
        return '';
    }

    const seen = new Set<string>();
    let result = '';
    for (const char of normalized) {
        if (char === ' ' || char === '+') {
            continue;
        }
        if (!seen.has(char)) {
            seen.add(char);
            result += char;
        }
    }

    return result;
}

export function normalizeTurnoCode(value: string | null | undefined): string {
    const raw = String(value || '').trim().toUpperCase();
    if (!raw) {
        return '';
    }
    if (/[0-9]/.test(raw)) {
        return raw;
    }
    return deduplicateInitials(raw) || raw;
}

export function combineCodesByInitial(codes: string[]): string {
    const normalizedCodes = (codes || [])
        .map((code) => deduplicateInitials(code || ''))
        .filter(Boolean);

    if (!normalizedCodes.length) {
        return '';
    }

    const seenChars = new Set<string>();
    let result = '';
    for (const code of normalizedCodes) {
        for (const char of code) {
            if (seenChars.has(char)) {
                continue;
            }
            seenChars.add(char);
            result += char;
        }
    }

    return result;
}
