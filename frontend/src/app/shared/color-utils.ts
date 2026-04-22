/**
 * Returns '#000000' or '#ffffff' — whichever has better WCAG contrast
 * against the given background hex color (3 or 6 digit, with or without #).
 *
 * Use this wherever a colored badge/chip needs readable text:
 *   [ngStyle]="{ color: contrastTextColor(bgHex) }"
 */
export function contrastTextColor(bgHex: string): '#000000' | '#ffffff' {
    const rgbToHex = (rgb: string): string | null => {
        const m = rgb.match(/rgba?\(([^)]+)\)/i);
        if (!m?.[1]) return null;

        const channelSource = m[1].replace('/', ' ');
        const parts = channelSource
            .split(/[\s,]+/)
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p) => Number(p));
        if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) return null;

        const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
        return `#${toHex(parts[0])}${toHex(parts[1])}${toHex(parts[2])}`;
    };

    const normalizeHex = (input: string): string | null => {
        const raw = String(input || '').trim().toLowerCase();
        if (!raw.startsWith('#')) {
            return null;
        }
        const hex = raw.slice(1);
        if (![3, 4, 6, 8].includes(hex.length) || !/^[0-9a-f]+$/.test(hex)) {
            return null;
        }
        const full = (hex.length === 3 || hex.length === 4)
            ? hex.slice(0, 3).split('').map((c) => c + c).join('')
            : hex.slice(0, 6);
        return `#${full}`;
    };

    const normalizeColor = (input: string): string | null => {
        const raw = String(input || '').trim().toLowerCase();
        if (!raw) return null;
        if (raw.startsWith('#')) {
            return normalizeHex(raw);
        }
        if (raw.startsWith('rgb(') || raw.startsWith('rgba(')) {
            return rgbToHex(raw);
        }
        return null;
    };

    const extractColors = (input: string): string[] => {
        const raw = String(input || '').trim().toLowerCase();
        if (!raw) return [];

        if (/gradient\(/.test(raw)) {
            const colors: string[] = [];

            const hexMatches = raw.match(/#[0-9a-f]{3,8}\b/g) || [];
            for (const token of hexMatches) {
                const normalized = normalizeHex(token);
                if (normalized) colors.push(normalized);
            }

            const rgbMatches = raw.match(/rgba?\(([^)]+)\)/g) || [];
            for (const token of rgbMatches) {
                const normalized = rgbToHex(token);
                if (normalized) colors.push(normalized);
            }

            return Array.from(new Set(colors));
        }

        const single = normalizeColor(raw);
        return single ? [single] : [];
    };

    const toLinear = (c: number): number => (
        c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    );

    const luminance = (hex: string): number => {
        const full = hex.replace('#', '');
        const r = parseInt(full.slice(0, 2), 16) / 255;
        const g = parseInt(full.slice(2, 4), 16) / 255;
        const b = parseInt(full.slice(4, 6), 16) / 255;
        return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    };

    const palette = extractColors(bgHex);
    if (!palette.length) return '#000000';

    let minContrastBlack = Number.POSITIVE_INFINITY;
    let minContrastWhite = Number.POSITIVE_INFINITY;
    let sumContrastBlack = 0;
    let sumContrastWhite = 0;

    for (const color of palette) {
        const l = luminance(color);
        const contrastBlack = (l + 0.05) / 0.05;
        const contrastWhite = 1.05 / (l + 0.05);

        minContrastBlack = Math.min(minContrastBlack, contrastBlack);
        minContrastWhite = Math.min(minContrastWhite, contrastWhite);
        sumContrastBlack += contrastBlack;
        sumContrastWhite += contrastWhite;
    }

    if (Math.abs(minContrastWhite - minContrastBlack) < 0.001) {
        return sumContrastWhite >= sumContrastBlack ? '#ffffff' : '#000000';
    }

    return minContrastWhite > minContrastBlack ? '#ffffff' : '#000000';
}
