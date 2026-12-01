/**
 * Normaliza un evento 'keypress' emitido por Node readline.emitKeypressEvents
 * al formato unificado { name, char, ctrl, shift }.
 */
function normalizeKeypress(str, key = {}) {
    const name = key?.name;
    const ctrl = Boolean(key?.ctrl);
    const shift = Boolean(key?.shift);

    if (ctrl && name === 'c') return { name: 'c', ctrl: true, shift };
    if (ctrl && name === 'a') return { name: 'a', ctrl: true, shift };
    if (ctrl && name === 's') return { name: 's', ctrl: true, shift };
    if (ctrl && name === 'u') return { name: 'u', ctrl: true, shift };

    if (name === 'up' || name === 'down' || name === 'left' || name === 'right') {
        return { name, ctrl, shift };
    }
    if (name === 'home' || name === 'end' || name === 'pageup' || name === 'pagedown') {
        return { name, ctrl, shift };
    }
    if (name === 'tab') {
        return { name: 'tab', ctrl, shift };
    }
    if (name === 'return' || name === 'enter') {
        return { name: 'enter', ctrl, shift };
    }
    if (name === 'space') {
        return { name: 'space', char: ' ', ctrl, shift };
    }
    if (name === 'backspace' || name === 'delete' || name === 'escape') {
        return { name, ctrl, shift };
    }

    if (typeof str === 'string' && str.length > 0 && !ctrl) {
        const code = str.codePointAt(0);
        if (code >= 32) {
            return { name: 'char', char: str, ctrl: false, shift };
        }
    }

    return null;
}

/**
 * Parsea secuencias de teclado desde un Buffer/string raw (útil en tests y fallback).
 * Devuelve un arreglo de eventos: { name, char, ctrl, shift }
 */
function parseKeyEvents(chunk) {
    const str = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
    const events = [];
    let i = 0;

    while (i < str.length) {
        const ch = str[i];

        if (ch === '\x1b') {
            const rest = str.slice(i);

            const arrowMatch = rest.match(/^\x1b(?:\[(?:1;\d+)?([ABCD])|O([ABCD]))/);
            if (arrowMatch) {
                const dir = arrowMatch[1] || arrowMatch[2];
                const map = { A: 'up', B: 'down', C: 'right', D: 'left' };
                events.push({ name: map[dir] });
                i += arrowMatch[0].length;
                continue;
            }
            if (rest.startsWith('\x1b[Z')) {
                events.push({ name: 'tab', shift: true });
                i += 3;
                continue;
            }
            if (rest.startsWith('\x1b[H') || rest.startsWith('\x1b[1~') || rest.startsWith('\x1bOH')) {
                events.push({ name: 'home' });
                i += rest.startsWith('\x1b[1~') ? 4 : 3;
                continue;
            }
            if (rest.startsWith('\x1b[F') || rest.startsWith('\x1b[4~') || rest.startsWith('\x1bOF')) {
                events.push({ name: 'end' });
                i += rest.startsWith('\x1b[4~') ? 4 : 3;
                continue;
            }
            if (rest.startsWith('\x1b[3~')) {
                events.push({ name: 'delete' });
                i += 4;
                continue;
            }
            if (rest.startsWith('\x1b[5~')) {
                events.push({ name: 'pageup' });
                i += 4;
                continue;
            }
            if (rest.startsWith('\x1b[6~')) {
                events.push({ name: 'pagedown' });
                i += 4;
                continue;
            }

            const unknownCsi = rest.match(/^\x1b\[[0-9;?]*[A-Za-z~]/);
            if (unknownCsi) {
                i += unknownCsi[0].length;
                continue;
            }

            events.push({ name: 'escape' });
            i += 1;
            continue;
        }

        const code = ch.charCodeAt(0);

        if (code === 3) {
            events.push({ name: 'c', ctrl: true });
            i += 1;
            continue;
        }
        if (code === 1) {
            events.push({ name: 'a', ctrl: true });
            i += 1;
            continue;
        }
        if (code === 19) {
            events.push({ name: 's', ctrl: true });
            i += 1;
            continue;
        }
        if (code === 21) {
            events.push({ name: 'u', ctrl: true });
            i += 1;
            continue;
        }
        if (ch === '\r' || ch === '\n') {
            events.push({ name: 'enter' });
            i += 1;
            continue;
        }
        if (ch === '\t') {
            events.push({ name: 'tab', shift: false });
            i += 1;
            continue;
        }
        if (code === 127 || code === 8) {
            events.push({ name: 'backspace' });
            i += 1;
            continue;
        }
        if (ch === ' ') {
            events.push({ name: 'space', char: ' ' });
            i += 1;
            continue;
        }

        if (code >= 32) {
            const cp = str.codePointAt(i);
            const char = String.fromCodePoint(cp);
            events.push({ name: 'char', char });
            i += char.length;
            continue;
        }

        i += 1;
    }

    return events;
}

module.exports = {
    normalizeKeypress,
    parseKeyEvents
};
