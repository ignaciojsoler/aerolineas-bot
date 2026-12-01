const ESC = '\x1b';

const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

const codes = {
    reset: `${ESC}[0m`,
    bold: `${ESC}[1m`,
    dim: `${ESC}[2m`,
    inverse: `${ESC}[7m`,

    // Colores estándar y brillantes
    white: `${ESC}[97m`,
    gray: `${ESC}[90m`,
    lightGray: `${ESC}[37m`,
    cyan: `${ESC}[96m`,
    blue: `${ESC}[94m`,
    sky: `${ESC}[38;5;39m`,
    green: `${ESC}[92m`,
    yellow: `${ESC}[93m`,
    amber: `${ESC}[38;5;214m`,
    red: `${ESC}[91m`,

    // Fondos
    bgBlue: `${ESC}[48;5;24m`,
    bgDark: `${ESC}[48;5;235m`,
    bgCyan: `${ESC}[48;5;31m`,
    bgGreen: `${ESC}[48;5;22m`,
    bgRed: `${ESC}[48;5;52m`,
    bgAmber: `${ESC}[48;5;94m`
};

function style(text, ...styles) {
    if (!styles.length) return String(text);
    return `${styles.join('')}${text}${codes.reset}`;
}

function stripAnsi(str) {
    return String(str || '').replace(ANSI_REGEX, '');
}

function visibleLength(str) {
    return Array.from(stripAnsi(str)).length;
}

/**
 * Trunca texto respetando secuencias ANSI y añade elipsis si excede maxWidth.
 */
function truncate(str, maxWidth) {
    const input = String(str || '');
    if (maxWidth <= 0) return '';
    if (visibleLength(input) <= maxWidth) return input;

    const target = maxWidth > 1 ? maxWidth - 1 : maxWidth;
    let out = '';
    let visible = 0;
    let i = 0;

    while (i < input.length && visible < target) {
        if (input[i] === ESC && input[i + 1] === '[') {
            const match = input.slice(i).match(/^\x1b\[[0-9;]*m/);
            if (match) {
                out += match[0];
                i += match[0].length;
                continue;
            }
        }
        const cp = input.codePointAt(i);
        const char = String.fromCodePoint(cp);
        out += char;
        i += char.length;
        visible += 1;
    }

    if (maxWidth > 1) {
        out += '…';
    }
    return `${out}${codes.reset}`;
}

function padRight(str, width) {
    const truncated = truncate(str, width);
    const len = visibleLength(truncated);
    if (len >= width) return truncated;
    return `${truncated}${' '.repeat(width - len)}`;
}

function padLeft(str, width) {
    const truncated = truncate(str, width);
    const len = visibleLength(truncated);
    if (len >= width) return truncated;
    return `${' '.repeat(width - len)}${truncated}`;
}

function drawBox(innerLines, width, title = '', borderColor = codes.gray, titleColor = codes.cyan) {
    const safeWidth = Math.max(4, width);
    const innerWidth = safeWidth - 2;
    const out = [];

    let topBorder;
    if (title) {
        const cleanTitle = truncate(` ${title} `, Math.max(0, innerWidth - 2));
        const titleLen = visibleLength(cleanTitle);
        const rightDashes = Math.max(0, innerWidth - 1 - titleLen);
        topBorder = `${borderColor}╭─${codes.reset}${titleColor}${codes.bold}${cleanTitle}${codes.reset}${borderColor}${'─'.repeat(rightDashes)}╮${codes.reset}`;
    } else {
        topBorder = `${borderColor}╭${'─'.repeat(innerWidth)}╮${codes.reset}`;
    }
    out.push(topBorder);

    for (const line of innerLines) {
        const content = padRight(line, innerWidth);
        out.push(`${borderColor}│${codes.reset}${content}${borderColor}│${codes.reset}`);
    }

    out.push(`${borderColor}╰${'─'.repeat(innerWidth)}╯${codes.reset}`);
    return out;
}

function formatARS(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return '$0';
    return `$${Math.round(num).toLocaleString('es-AR')}`;
}

function maskSecret(secret) {
    const str = String(secret || '');
    if (!str) return '';
    return '•'.repeat(Math.min(18, Math.max(8, str.length)));
}

module.exports = {
    ESC,
    codes,
    style,
    stripAnsi,
    visibleLength,
    truncate,
    padRight,
    padLeft,
    drawBox,
    formatARS,
    maskSecret
};
