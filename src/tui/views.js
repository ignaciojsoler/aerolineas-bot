const dayjs = require('dayjs');
const {
    codes,
    style,
    stripAnsi,
    visibleLength,
    padRight,
    padLeft,
    drawBox,
    formatARS,
    maskSecret
} = require('./ansi');
const { describeCron, formatCountdown, CRON_PRESETS } = require('../cronUtils');
const { getAllAirports } = require('../airports');

const TABS = [
    { id: 'dashboard', label: 'Resumen' },
    { id: 'origins', label: 'Orígenes' },
    { id: 'destinations', label: 'Destinos' },
    { id: 'cron', label: 'Cron & Precio' },
    { id: 'email', label: 'Email & Key' }
];

const SPINNER_FRAMES = ['|', '/', '-', '\\'];

function getDashboardActions(config, botState) {
    return [
        {
            id: 'search',
            label: botState.isSearching ? '[S] Buscando vuelos...' : '[S] Buscar vuelos ahora',
            status: botState.isSearching ? 'En progreso' : 'Ejecutar búsqueda manual'
        },
        {
            id: 'cron',
            label: '[C] Cron automático',
            status: config.bot.cronEnabled
                ? `ACTIVO (${describeCron(config.bot.checkInterval)})`
                : 'INACTIVO'
        },
        {
            id: 'email',
            label: '[E] Notificaciones por Email',
            status: config.email.enabled ? 'ACTIVO' : 'INACTIVO'
        }
    ];
}

function renderHeader(state, width) {
    const { config, botState, spinnerIdx, savedPulseUntil, now } = state;
    const isSearching = botState.isSearching;
    const spinner = SPINNER_FRAMES[spinnerIdx % SPINNER_FRAMES.length];

    const title = style(' AEROLINEAS BOT ', codes.bold, codes.white, codes.bgBlue);

    const searchPill = isSearching
        ? style(` ${spinner} Buscando `, codes.bold, codes.yellow)
        : style(' ● Listo ', codes.green);

    let cronPill;
    if (config.bot.cronEnabled) {
        const countdown = formatCountdown(botState.nextRunAt, now);
        cronPill = style(` Cron: ON (${countdown}) `, codes.green);
    } else {
        cronPill = style(' Cron: OFF ', codes.gray);
    }

    const emailValid = Boolean(config.email.user && config.email.pass && config.email.to);
    let emailPill;
    if (config.email.enabled && emailValid) {
        emailPill = style(' Email: ON ', codes.green);
    } else if (config.email.enabled && !emailValid) {
        emailPill = style(' Email: ! Falta Key ', codes.amber);
    } else {
        emailPill = style(' Email: OFF ', codes.gray);
    }

    const pricePill = style(` Max: ${formatARS(config.bot.maxPrice)} `, codes.cyan, codes.bold);

    const savedPill = savedPulseUntil && now.getTime() < savedPulseUntil
        ? style(' ✓ Guardado ', codes.green, codes.bold)
        : '';

    const line1 = padRight(
        `${title} ${searchPill}${style('│', codes.gray)}${cronPill}${style('│', codes.gray)}${emailPill}${style('│', codes.gray)}${pricePill}${savedPill}`,
        width
    );

    const tabChips = TABS.map((tab, idx) => {
        let countSuffix = '';
        if (tab.id === 'origins') countSuffix = ` (${config.search.origins.length})`;
        if (tab.id === 'destinations') countSuffix = ` (${config.search.destinations.length})`;
        const text = ` [${idx + 1}] ${tab.label}${countSuffix} `;
        if (idx === state.activeTab) {
            return style(text, codes.bold, codes.white, codes.bgCyan);
        }
        return style(text, codes.lightGray);
    });

    const line2 = padRight(tabChips.join(' '), width);

    let line3;
    if (state.toast && now.getTime() < state.toast.expiresAt) {
        const toastColor = state.toast.type === 'error'
            ? codes.red
            : state.toast.type === 'warn'
                ? codes.amber
                : codes.green;
        const prefix = state.toast.type === 'error' ? '!' : state.toast.type === 'warn' ? '!' : '✓';
        line3 = padRight(style(` ${prefix} ${state.toast.message}`, codes.bold, toastColor), width);
    } else {
        line3 = style('─'.repeat(Math.max(1, width)), codes.gray);
    }

    return [line1, line2, line3];
}

function renderProgressBar(progress, barWidth) {
    const total = progress?.total || 0;
    const current = progress?.current || 0;
    const ratio = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
    const filled = Math.round(barWidth * ratio);
    const empty = Math.max(0, barWidth - filled);
    const bar = `${style('█'.repeat(filled), codes.cyan)}${style('░'.repeat(empty), codes.gray)}`;
    const pct = total > 0 ? `${Math.round(ratio * 100)}%` : '...';
    const route = progress?.origin && progress?.destination
        ? `${progress.origin}->${progress.destination} (${progress.monthLabel || ''})`
        : 'Obteniendo token...';
    return `${bar} ${pct} (${current}/${total}) ${style(route, codes.lightGray)}`;
}

function renderDashboard(state, width, bodyHeight) {
    const { config, botState, logs, resultsScroll, dashboardCursor = 0 } = state;
    const lines = [];
    const innerWidth = Math.max(20, width - 2);

    const originsPreview = config.search.origins.length > 0
        ? config.search.origins.slice(0, 6).join(', ') + (config.search.origins.length > 6 ? ` (+${config.search.origins.length - 6})` : '')
        : style('Ninguno', codes.red);

    const destPreview = config.search.destinations.length > 0
        ? config.search.destinations.slice(0, 6).join(', ') + (config.search.destinations.length > 6 ? ` (+${config.search.destinations.length - 6})` : '')
        : style('Ninguno', codes.red);

    const monthsPreview = config.search.months.length > 0
        ? config.search.months.map((m) => dayjs().add(m, 'month').format('MMM')).join(', ')
        : style('Ninguno', codes.red);

    const flightTypeLabel = config.search.onlyOneWay ? 'Solo Ida' : 'Ida y Vuelta';

    const summaryLines = [
        ` ${style('Orígenes:', codes.bold, codes.cyan)} ${originsPreview}   ${style('Destinos:', codes.bold, codes.cyan)} ${destPreview}`,
        ` ${style('Meses:', codes.bold, codes.cyan)} ${monthsPreview}   ${style('Tipo:', codes.bold, codes.cyan)} ${flightTypeLabel} (${config.search.adults} adt)   ${style('Umbral:', codes.bold, codes.cyan)} ${formatARS(config.bot.maxPrice)}   ${style('Workers:', codes.bold, codes.cyan)} ${config.bot.concurrency}x`
    ];

    if (botState.isSearching) {
        const barW = Math.max(12, Math.min(28, width - 52));
        summaryLines.push(` ${style('Progreso:', codes.bold, codes.yellow)} ${renderProgressBar(botState.progress, barW)}`);
    }

    const actions = getDashboardActions(config, botState);
    actions.forEach((act, idx) => {
        const focused = dashboardCursor === idx;
        const pointer = focused ? style('▸', codes.cyan, codes.bold) : ' ';
        const statusColor = act.id === 'cron'
            ? (config.bot.cronEnabled ? codes.green : codes.gray)
            : act.id === 'email'
                ? (config.email.enabled ? codes.green : codes.gray)
                : codes.cyan;
        let row = ` ${pointer} ${style(padRight(act.label, 30), focused ? codes.white : codes.lightGray, focused ? codes.bold : '')} ${style(act.status, statusColor)}`;
        if (focused) {
            row = `${codes.bgDark}${padRight(row, innerWidth)}${codes.reset}`;
        }
        summaryLines.push(row);
    });

    const summaryBox = drawBox(summaryLines, width, 'Panel de Control (↑↓ Elegir · Enter Ejecutar)', codes.sky, codes.white);
    lines.push(...summaryBox);

    const remainingHeight = Math.max(8, bodyHeight - summaryBox.length);
    const logsBoxHeight = Math.min(6, Math.max(4, Math.floor(remainingHeight * 0.32)));
    const resultsBoxHeight = Math.max(5, remainingHeight - logsBoxHeight);

    const innerResultRows = Math.max(2, resultsBoxHeight - 2);
    const flights = botState.lastFlights || [];
    const resultLines = [];

    let statusLine;
    if (botState.lastError) {
        statusLine = style(` ! Error: ${botState.lastError}`, codes.red);
    } else if (botState.lastSearchAt) {
        const timeStr = dayjs(botState.lastSearchAt).format('HH:mm:ss');
        const sec = ((botState.lastSearchDurationMs || 0) / 1000).toFixed(1);
        statusLine = style(
            ` Última búsqueda: ${timeStr} (${sec}s) · ${flights.length} ofertas <= ${formatARS(config.bot.maxPrice)} (de ${botState.lastScannedCount} revisadas)`,
            codes.lightGray
        );
    } else {
        statusLine = style(' Aún no se ejecutaron búsquedas. Usa [←→] para cambiar de pestaña o [S] para buscar.', codes.lightGray);
    }
    resultLines.push(statusLine);

    if (flights.length > 0 && innerResultRows >= 3) {
        const headerRow = style(
            ` ${padRight('RUTA', 9)} ${padRight('TIPO', 6)} ${padRight('FECHA', 11)} ${padRight('HORA', 6)} ${padLeft('PRECIO', 12)}  ${padRight('ASIENTOS', 10)} ${padRight('ESCALAS', 10)}`,
            codes.bold,
            codes.cyan
        );
        resultLines.push(headerRow);

        const maxRows = innerResultRows - 2;
        const maxOffset = Math.max(0, flights.length - maxRows);
        const offset = Math.min(Math.max(0, resultsScroll), maxOffset);
        const visibleFlights = flights.slice(offset, offset + maxRows);

        visibleFlights.forEach((f, idx) => {
            const globalIdx = offset + idx;
            const flightRowCursor = dashboardCursor - actions.length;
            const isFlightFocused = flightRowCursor >= 0 && globalIdx === flightRowCursor;
            const tipo = f.type === 'outbound' ? 'IDA' : 'VUELTA';
            const dateFmt = dayjs(f.date).isValid() ? dayjs(f.date).format('DD/MM/YYYY') : f.date;
            const priceText = padLeft(formatARS(f.totalPrice), 12);
            const priceColored = globalIdx === 0
                ? style(priceText, codes.bold, codes.green)
                : style(priceText, codes.green);
            const seatsText = f.lowAvailability
                ? style(padRight(`${f.seatsAvailable} (Ult!)`, 10), codes.amber)
                : padRight(`${f.seatsAvailable} disp`, 10);
            const stopsText = f.stops === 0 ? 'Directo' : `${f.stops} esc.`;
            const pointer = isFlightFocused ? style('▸', codes.cyan, codes.bold) : ' ';

            let row = `${pointer}${style(padRight(f.route, 9), codes.bold, codes.white)} ${padRight(tipo, 6)} ${padRight(dateFmt, 11)} ${padRight(f.departureTime, 6)} ${priceColored}  ${seatsText} ${padRight(stopsText, 10)}`;
            if (isFlightFocused) {
                row = `${codes.bgDark}${padRight(row, innerWidth)}${codes.reset}`;
            }
            resultLines.push(row);
        });
    } else if (botState.lastSearchAt && flights.length === 0) {
        resultLines.push(style(` Ningún vuelo encontrado por debajo de ${formatARS(config.bot.maxPrice)}. Prueba subir el umbral en [4] Cron & Precio.`, codes.gray));
    }

    while (resultLines.length < innerResultRows) {
        resultLines.push('');
    }

    const resultTitle = flights.length > 0
        ? `Vuelos Baratos Encontrados (${flights.length})`
        : 'Resultados de Búsqueda';
    lines.push(...drawBox(resultLines.slice(0, innerResultRows), width, resultTitle, codes.gray, codes.cyan));

    const innerLogRows = Math.max(2, logsBoxHeight - 2);
    const tailLogs = logs.slice(-innerLogRows);
    const logLines = tailLogs.map((entry) => {
        const ts = String(entry.timestamp || '').slice(11, 19);
        const lvl = String(entry.level || 'info').toUpperCase();
        const lvlColor = lvl === 'ERROR' ? codes.red : lvl === 'WARN' ? codes.amber : codes.cyan;
        return ` ${style(ts, codes.gray)} ${style(padRight(lvl, 5), lvlColor)} ${entry.message}`;
    });
    while (logLines.length < innerLogRows) {
        logLines.push('');
    }
    lines.push(...drawBox(logLines.slice(0, innerLogRows), width, 'Actividad Reciente', codes.gray, codes.lightGray));

    return lines;
}

function getFilteredAirports(state, mode) {
    const { config, filterQuery } = state;
    const selected = mode === 'origins' ? config.search.origins : config.search.destinations;
    const all = getAllAirports(config.search.customAirports, selected);
    const q = (filterQuery || '').trim().toLowerCase();
    if (!q) return all;
    return all.filter((a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q)
    );
}

function renderAirportChecklist(state, mode, width, bodyHeight) {
    const { config, filterQuery, filterActive } = state;
    const isOrigins = mode === 'origins';
    const selectedList = isOrigins ? config.search.origins : config.search.destinations;
    const selectedSet = new Set(selectedList);
    const items = getFilteredAirports(state, mode);

    const cursor = Math.min(Math.max(0, state.airportCursor[mode] || 0), Math.max(0, items.length - 1));
    const lines = [];

    const selectedSummary = selectedList.length > 0
        ? style(selectedList.join(', '), codes.green, codes.bold)
        : style('Ninguno seleccionado (selecciona al menos 1 para buscar)', codes.amber, codes.bold);

    const filterDisplay = filterActive
        ? `${style('Buscar:', codes.bold, codes.yellow)} ${style(filterQuery, codes.white)}${style('█', codes.cyan)} ${style('(Enter confirmar · Esc limpiar)', codes.gray)}`
        : filterQuery
            ? `${style('Filtro:', codes.bold, codes.cyan)} "${filterQuery}" (${items.length} resultados) ${style('[/] editar · [Esc] limpiar', codes.gray)}`
            : style('[/] Filtrar por código o ciudad   [Space] Tildar/Destildar   [A] Todos   [N] Ninguno   [+] Agregar IATA', codes.lightGray);

    const topLines = [
        ` ${style(`Seleccionados (${selectedList.length}):`, codes.bold, codes.white)} ${selectedSummary}`,
        ` ${filterDisplay}`
    ];
    const topBox = drawBox(topLines, width, isOrigins ? 'Selección de Orígenes' : 'Selección de Destinos', codes.sky, codes.white);
    lines.push(...topBox);

    const listBoxHeight = Math.max(6, bodyHeight - topBox.length);
    const innerRows = Math.max(3, listBoxHeight - 2);
    const innerWidth = Math.max(20, width - 2);

    const listLines = [];
    if (items.length === 0) {
        listLines.push('');
        listLines.push(style('  No hay aeropuertos que coincidan con el filtro. Presiona [Esc] para limpiar o [+] para agregar.', codes.amber));
    } else {
        let scroll = state.airportScroll[mode] || 0;
        if (cursor < scroll) scroll = cursor;
        if (cursor >= scroll + innerRows) scroll = cursor - innerRows + 1;
        scroll = Math.max(0, Math.min(scroll, Math.max(0, items.length - innerRows)));

        const visible = items.slice(scroll, scroll + innerRows);
        visible.forEach((airport, idx) => {
            const realIdx = scroll + idx;
            const isFocused = realIdx === cursor;
            const isChecked = selectedSet.has(airport.code);

            const pointer = isFocused ? style('▸', codes.cyan, codes.bold) : ' ';
            const checkbox = isChecked
                ? style('[✓]', codes.green, codes.bold)
                : style('[ ]', codes.gray);
            const codeTxt = isChecked
                ? style(padRight(airport.code, 4), codes.bold, codes.white)
                : style(padRight(airport.code, 4), codes.lightGray);

            const groupTag = airport.group === 'Internacional'
                ? style('Internacional', codes.cyan)
                : airport.group === 'Personalizado'
                    ? style('Personalizado', codes.amber)
                    : style('Argentina', codes.gray);

            const nameMax = Math.max(12, innerWidth - 28);
            const nameTxt = padRight(airport.name, nameMax);

            let scrollChar = ' ';
            if (items.length > innerRows) {
                const ratio = scroll / Math.max(1, items.length - innerRows);
                const thumbRow = Math.round(ratio * (innerRows - 1));
                scrollChar = idx === thumbRow ? style('█', codes.cyan) : style('│', codes.gray);
            }

            let row = ` ${pointer} ${checkbox} ${codeTxt} ${nameTxt} ${padRight(groupTag, 14)}`;
            row = `${padRight(row, innerWidth - 1)}${scrollChar}`;

            if (isFocused) {
                row = `${codes.bgDark}${row}${codes.reset}`;
            }
            listLines.push(row);
        });
    }

    while (listLines.length < innerRows) {
        listLines.push('');
    }

    const listTitle = `Aeropuertos (${items.length}) · ↑↓ Mover · Space Tildar/Destildar`;
    lines.push(...drawBox(listLines.slice(0, innerRows), width, listTitle, codes.gray, codes.cyan));

    return lines;
}

function getCronSettingsItems(config) {
    const items = [
        {
            id: 'cronEnabled',
            label: 'Ejecución automática (Cron)',
            value: config.bot.cronEnabled ? style('[✓] ACTIVADO', codes.green, codes.bold) : style('[ ] DESACTIVADO', codes.gray),
            hint: 'Space/Enter para activar o desactivar'
        },
        {
            id: 'checkInterval',
            label: 'Frecuencia del Cron',
            value: `${style(describeCron(config.bot.checkInterval), codes.cyan, codes.bold)} ${style(`(${config.bot.checkInterval})`, codes.gray)}`,
            hint: 'Enter para elegir/editar · +/- cambiar preset'
        },
        {
            id: 'maxPrice',
            label: 'Umbral de precio máximo (ARS)',
            value: style(formatARS(config.bot.maxPrice), codes.green, codes.bold),
            hint: 'Enter para escribir monto · +/- ajusta $5.000'
        },
        {
            id: 'onlyOneWay',
            label: 'Tipo de búsqueda',
            value: config.search.onlyOneWay
                ? style('Solo Ida (ONE_WAY)', codes.cyan, codes.bold)
                : style('Ida y Vuelta (ROUND_TRIP)', codes.cyan, codes.bold),
            hint: 'Space/Enter para alternar'
        },
        {
            id: 'adults',
            label: 'Pasajeros adultos',
            value: style(`${config.search.adults} adulto${config.search.adults > 1 ? 's' : ''}`, codes.white, codes.bold),
            hint: '+/- o Enter para ajustar (1-9)'
        },
        {
            id: 'concurrency',
            label: 'Concurrencia (workers paralelos)',
            value: style(`${config.bot.concurrency || 4}x`, codes.cyan, codes.bold) + style(' (recomendado: 4, máx: 10)', codes.gray),
            hint: '+/- o Enter para ajustar (1-10 workers)'
        }
    ];

    const selectedMonths = new Set(config.search.months || []);
    for (let offset = 0; offset <= 5; offset++) {
        const monthDate = dayjs().add(offset, 'month');
        const label = offset === 0
            ? `Mes actual (+0 · ${monthDate.format('MMMM YYYY')})`
            : `+${offset} ${offset === 1 ? 'mes' : 'meses'} (${monthDate.format('MMMM YYYY')})`;
        const checked = selectedMonths.has(offset);
        items.push({
            id: `month:${offset}`,
            monthOffset: offset,
            label,
            value: checked ? style('[✓] Incluido', codes.green, codes.bold) : style('[ ] Omitido', codes.gray),
            hint: 'Space/Enter para tildar o destildar mes'
        });
    }

    return items;
}

function renderCronSettings(state, width, bodyHeight) {
    const { config, cronCursor } = state;
    const items = getCronSettingsItems(config);
    const cursor = Math.min(Math.max(0, cronCursor), items.length - 1);

    const innerRows = Math.max(8, bodyHeight - 2);
    const innerWidth = Math.max(30, width - 2);
    const rows = [];

    rows.push(style(' Configura cuándo corre el bot automáticamente, tu presupuesto límite y los meses a monitorear.', codes.lightGray));
    rows.push('');

    items.forEach((item, idx) => {
        if (idx === 6) {
            rows.push(style(' ── Meses a buscar (tildar/destildar) ────────────────────────────────────', codes.cyan));
        }
        const focused = idx === cursor;
        const pointer = focused ? style('▸', codes.cyan, codes.bold) : ' ';
        const labelCol = padRight(item.label, Math.min(38, Math.floor(innerWidth * 0.42)));
        let line = ` ${pointer} ${style(labelCol, focused ? codes.white : codes.lightGray, focused ? codes.bold : '')}  ${item.value}`;
        if (focused) {
            line = `${codes.bgDark}${padRight(line, innerWidth)}${codes.reset}`;
        }
        rows.push(line);
    });

    const activeItem = items[cursor];
    while (rows.length < innerRows - 2) {
        rows.push('');
    }
    rows.push(style('─'.repeat(Math.max(1, innerWidth)), codes.gray));
    rows.push(` ${style('Ayuda:', codes.bold, codes.cyan)} ${style(activeItem.hint, codes.lightGray)}`);

    return drawBox(rows.slice(0, innerRows), width, 'Cron, Umbral de Precio & Parámetros de Búsqueda', codes.sky, codes.white);
}

function getEmailSettingsItems(state) {
    const { config, revealEmailPass } = state;
    const hasPass = Boolean(config.email.pass);
    const passDisplay = !hasPass
        ? style('(sin configurar — requiere App Password)', codes.amber)
        : revealEmailPass
            ? style(config.email.pass, codes.yellow)
            : style(maskSecret(config.email.pass), codes.green);

    return [
        {
            id: 'emailEnabled',
            label: 'Notificaciones por Email',
            value: config.email.enabled
                ? style('[✓] ACTIVADO', codes.green, codes.bold)
                : style('[ ] DESACTIVADO', codes.gray),
            hint: 'Space/Enter para activar o desactivar (requiere Email + Key + Destinatario)'
        },
        {
            id: 'emailUser',
            label: 'Email remitente (EMAIL_USER)',
            value: config.email.user
                ? style(config.email.user, codes.white)
                : style('(sin configurar)', codes.amber),
            hint: 'Enter para editar tu cuenta Gmail (ej: usuario@gmail.com)'
        },
        {
            id: 'emailPass',
            label: 'Key / App Password (EMAIL_PASS)',
            value: passDisplay,
            hint: 'Enter para ingresar/cambiar la Key · [V] Mostrar/Ocultar'
        },
        {
            id: 'emailTo',
            label: 'Destinatarios (EMAIL_TO)',
            value: config.email.to
                ? style(config.email.to, codes.white)
                : style('(sin configurar)', codes.amber),
            hint: 'Enter para editar correos destino (separados por coma)'
        },
        {
            id: 'testEmail',
            label: 'Probar configuración SMTP',
            value: state.testingEmail
                ? style('Enviando email de prueba...', codes.yellow)
                : style('[ Enviar email de prueba (T) ]', codes.bold, codes.white, codes.bgBlue),
            hint: 'Enter o [T] para verificar credenciales y enviar un correo de prueba'
        }
    ];
}

function renderEmailSettings(state, width, bodyHeight) {
    const { config, emailCursor } = state;
    const items = getEmailSettingsItems(state);
    const cursor = Math.min(Math.max(0, emailCursor), items.length - 1);
    const complete = Boolean(config.email.user && config.email.pass && config.email.to);

    const innerRows = Math.max(10, bodyHeight - 2);
    const innerWidth = Math.max(30, width - 2);
    const rows = [];

    let statusBanner;
    if (config.email.enabled && complete) {
        statusBanner = style(' Estado: LISTO — Se enviarán alertas por Gmail cuando aparezcan vuelos baratos.', codes.green, codes.bold);
    } else if (config.email.enabled && !complete) {
        statusBanner = style(' Estado: INCOMPLETO — Falta configurar correo o Key (App Password).', codes.amber, codes.bold);
    } else if (!config.email.enabled && complete) {
        statusBanner = style(' Estado: DESACTIVADO — Tus credenciales están guardadas; activa con [Space] o [E].', codes.lightGray);
    } else {
        statusBanner = style(' Estado: DESACTIVADO — Configura tu Gmail y Key (App Password) si querés activar alertas.', codes.lightGray);
    }

    rows.push(statusBanner);
    rows.push(style(' Nota: Para Gmail usá una "Contraseña de aplicación" (16 letras) desde myaccount.google.com/apppasswords.', codes.gray));
    rows.push('');

    items.forEach((item, idx) => {
        const focused = idx === cursor;
        const pointer = focused ? style('▸', codes.cyan, codes.bold) : ' ';
        const labelCol = padRight(item.label, Math.min(34, Math.floor(innerWidth * 0.42)));
        let line = ` ${pointer} ${style(labelCol, focused ? codes.white : codes.lightGray, focused ? codes.bold : '')}  ${item.value}`;
        if (focused) {
            line = `${codes.bgDark}${padRight(line, innerWidth)}${codes.reset}`;
        }
        rows.push(line);
        rows.push('');
    });

    const activeItem = items[cursor];
    while (rows.length < innerRows - 2) {
        rows.push('');
    }
    rows.push(style('─'.repeat(Math.max(1, innerWidth)), codes.gray));
    rows.push(` ${style('Ayuda:', codes.bold, codes.cyan)} ${style(activeItem.hint, codes.lightGray)}`);

    return drawBox(rows.slice(0, innerRows), width, 'Notificaciones por Email & Key (App Password)', codes.sky, codes.white);
}

function overlayBox(baseLines, modalLines, width, height) {
    const modalH = modalLines.length;
    const modalW = modalLines[0] ? visibleLength(modalLines[0]) : 40;
    const startRow = Math.max(0, Math.floor((height - modalH) / 2));
    const startCol = Math.max(0, Math.floor((width - modalW) / 2));

    const out = [];
    for (let r = 0; r < height; r++) {
        const rawBg = stripAnsi(baseLines[r] || '');
        if (r >= startRow && r < startRow + modalH) {
            const modalRow = modalLines[r - startRow];
            const leftPad = padRight(rawBg.slice(0, startCol), startCol);
            const rightStart = startCol + modalW;
            const rightLen = Math.max(0, width - rightStart);
            const rightPad = padRight(rawBg.slice(rightStart, rightStart + rightLen), rightLen);
            out.push(`${style(leftPad, codes.dim, codes.gray)}${modalRow}${style(rightPad, codes.dim, codes.gray)}`);
        } else {
            out.push(style(padRight(rawBg, width), codes.dim, codes.gray));
        }
    }
    return out;
}

function renderModal(state, baseLines, width, height) {
    const modal = state.modal;
    if (!modal) return baseLines;

    const modalWidth = Math.min(width - 4, modal.type === 'help' ? 74 : 64);
    const innerWidth = Math.max(20, modalWidth - 2);
    let innerLines = [];
    let title = modal.title || 'Editar';

    if (modal.type === 'input') {
        const displayVal = modal.masked ? maskSecret(modal.value) : modal.value;
        const inputStr = `${displayVal}${style('█', codes.cyan)}`;
        innerLines = [
            ` ${style(modal.description || '', codes.lightGray)}`,
            '',
            ` ${style('>', codes.cyan, codes.bold)} ${padRight(inputStr, innerWidth - 4)}`,
            modal.error ? ` ${style(`! ${modal.error}`, codes.red)}` : '',
            '',
            ` ${style('[Enter]', codes.cyan, codes.bold)} Guardar   ${style('[Esc]', codes.gray)} Cancelar`
        ];
    } else if (modal.type === 'cronPicker') {
        title = 'Elegir frecuencia del Cron';
        const options = [
            ...CRON_PRESETS,
            { label: 'Expresión cron personalizada...', expr: '__CUSTOM__' }
        ];
        innerLines.push(style(' Selecciona cada cuánto se buscarán vuelos:', codes.lightGray));
        innerLines.push('');
        options.forEach((opt, idx) => {
            const focused = idx === modal.cursor;
            const pointer = focused ? style('▸', codes.cyan, codes.bold) : ' ';
            const exprHint = opt.expr === '__CUSTOM__' ? '' : style(` (${opt.expr})`, codes.gray);
            let line = ` ${pointer} ${padRight(opt.label + exprHint, innerWidth - 4)}`;
            if (focused) {
                line = `${codes.bgDark}${padRight(line, innerWidth)}${codes.reset}`;
            }
            innerLines.push(line);
        });
        innerLines.push('');
        innerLines.push(` ${style('[Enter]', codes.cyan, codes.bold)} Seleccionar   ${style('[Esc]', codes.gray)} Cancelar`);
    } else if (modal.type === 'help') {
        title = 'Atajos de Teclado';
        innerLines = [
            ` ${style('Navegación global:', codes.bold, codes.cyan)}`,
            '  ← / → / Tab    Cambiar entre pestañas (o teclas 1-5)',
            '  ↑ / ↓          Mover cursor por opciones o vuelos',
            '  S              Buscar vuelos ahora',
            '  C              Activar / desactivar Cron',
            '  E              Activar / desactivar Email',
            '  Q / Ctrl+C     Salir de la aplicación',
            '',
            ` ${style('Listas y Configuración:', codes.bold, codes.cyan)}`,
            '  Space / Enter  Tildar, destildar o editar opción',
            '  + / -          Ajustar valores rápidos (umbral / frecuencia)',
            '  /              Filtrar aeropuertos (en Orígenes / Destinos)',
            '  A / N          Tildar todos / destildar todos (filtrados)',
            '  +              Agregar código IATA (en Orígenes / Destinos)',
            '  V / T          Ver Key / Enviar email de prueba (en Email)',
            '',
            ` ${style('Todas las configuraciones se guardan automáticamente en disco.', codes.green)}`,
            ` ${style('[Esc] o [Enter] para cerrar', codes.gray)}`
        ];
    }

    const box = drawBox(innerLines, modalWidth, title, codes.cyan, codes.white);
    return overlayBox(baseLines, box, width, height);
}

function renderFooter(state, width) {
    const tab = TABS[state.activeTab]?.id;
    let contextHint = '';
    if (tab === 'dashboard') {
        contextHint = '↑↓ Mover  [Enter] Ejecutar  [S] Buscar  [C] Cron  [E] Email';
    } else if (tab === 'origins' || tab === 'destinations') {
        contextHint = '↑↓ Mover  [Space] Tildar  [/] Filtrar  [A] Todos  [N] Ninguno  [+] IATA';
    } else if (tab === 'cron') {
        contextHint = '↑↓ Mover  [Space/Enter] Editar/Tildar  [+/-] Ajuste rápido';
    } else if (tab === 'email') {
        contextHint = '↑↓ Mover  [Enter] Editar  [Space] Activar  [V] Ver Key  [T] Probar';
    }

    const globalHint = '[←→/1-5] Pestañas  [?] Ayuda  [Q] Salir';
    const content = ` ${style(contextHint, codes.cyan)}  ${style('│', codes.gray)}  ${style(globalHint, codes.lightGray)}`;
    return [padRight(content, width)];
}

function renderScreen(state, width, height) {
    if (width < 56 || height < 16) {
        const msg = [
            '',
            style(' Terminal muy pequeña para la UI.', codes.amber, codes.bold),
            style(` Tamaño actual: ${width}x${height} (mínimo recomendado: 70x20)`, codes.lightGray),
            style(' Agranda la ventana o presiona [Q] para salir.', codes.gray)
        ];
        while (msg.length < height) msg.push('');
        return msg.slice(0, height).map((l) => padRight(l, width)).join('\n');
    }

    const header = renderHeader(state, width);
    const footer = renderFooter(state, width);
    const bodyHeight = Math.max(8, height - header.length - footer.length);

    let body;
    const tabId = TABS[state.activeTab]?.id || 'dashboard';
    if (tabId === 'dashboard') {
        body = renderDashboard(state, width, bodyHeight);
    } else if (tabId === 'origins') {
        body = renderAirportChecklist(state, 'origins', width, bodyHeight);
    } else if (tabId === 'destinations') {
        body = renderAirportChecklist(state, 'destinations', width, bodyHeight);
    } else if (tabId === 'cron') {
        body = renderCronSettings(state, width, bodyHeight);
    } else {
        body = renderEmailSettings(state, width, bodyHeight);
    }

    while (body.length < bodyHeight) {
        body.push(' '.repeat(width));
    }

    let fullLines = [
        ...header,
        ...body.slice(0, bodyHeight),
        ...footer
    ].slice(0, height);

    if (state.modal) {
        fullLines = renderModal(state, fullLines, width, height);
    }

    return fullLines.map((line) => padRight(line, width)).join('\n');
}

module.exports = {
    TABS,
    renderScreen,
    getDashboardActions,
    getFilteredAirports,
    getCronSettingsItems,
    getEmailSettingsItems
};
