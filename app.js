import { bisect, compileExpression, scanBrackets } from './model.js';

const el = id => document.getElementById(id);
const number = id => el(id).valueAsNumber;
const format = value => value === null || !Number.isFinite(value) ? '—' : Number(value.toPrecision(10)).toString();
const form = el('parameters'), canvas = el('graph'), ctx = canvas.getContext('2d');
const selector = el('root-select'), bolzano = el('use-bolzano');
const hint = 'Hover over the plot to inspect f(x).';
const examples = {
    cos: ['cos(x)', 0, 3, 0, 40],
    sin: ['sin(x)', 2, 4, 0, 40],
    poly: ['x^2 - 2', 0, 2, -2, 2],
    beam: ['cos(x)*cosh(x)-1', 4, 5, 4, 35],
};
const messages = {
    exact: 'An exact zero was found at the precision used.',
    converged: 'Bisection reached the requested tolerance.',
    same: 'The endpoint values have the same sign, so the bracket gives no root guarantee.',
    domain: 'The function is not real and finite at an evaluated point. Check its domain and continuity.',
    limit: 'Bisection reached the iteration limit before convergence.',
    precision: 'The interval reached the limit of numeric precision.',
};
let roots = [], selected = null, failedExample = null, plot = null, hovered = null;

function setStatus(id, message, error = false) {
    el(id).textContent = message;
    el(id).dataset.error = String(error);
}

function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!plot || !width || !height) return;

    const css = getComputedStyle(document.body);
    const color = key => css.getPropertyValue('--' + key).trim();
    const left = width > 420 ? 86 : 66, right = width - 16, top = 18, bottom = height - 28;
    const [xmin, xmax] = plot.x, [ymin, ymax] = plot.y;
    const X = x => left + (x - xmin) / (xmax - xmin) * (right - left);
    const Y = y => bottom - (y - ymin) / (ymax - ymin) * (bottom - top);
    const line = (x, y, endX, endY) => {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(endX, endY); ctx.stroke();
    };

    ctx.save();
    ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = color('accent');
    ctx.fillRect(X(plot.a), top, X(plot.b) - X(plot.a), bottom - top);
    ctx.restore();

    ctx.font = '12px ' + color('font-stack');
    ctx.fillStyle = color('text-muted');
    ctx.strokeStyle = color('border');
    const count = width > 500 ? 6 : 4;
    for (let i = 0; i <= count; i++) {
        const x = (1 - i / count) * xmin + i / count * xmax;
        const y = (1 - i / count) * ymin + i / count * ymax;
        ctx.textAlign = 'center';
        ctx.fillText(x.toPrecision(4), X(x), bottom + 17);
        ctx.textAlign = 'right';
        ctx.fillText(y.toPrecision(4), left - 6, Y(y) + 4);
        line(X(x), top, X(x), bottom);
        line(left, Y(y), right, Y(y));
    }

    ctx.save();
    ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
    ctx.strokeStyle = color('text-muted');
    if (ymin <= 0 && ymax >= 0) line(left, Y(0), right, Y(0));
    if (xmin <= 0 && xmax >= 0) line(X(0), top, X(0), bottom);
    ctx.strokeStyle = color('accent');
    ctx.lineWidth = 2;
    ctx.beginPath();
    let previous = null;
    for (const [x, y] of plot.points) {
        if (!Number.isFinite(y)) { previous = null; continue; }
        if (previous === null || Math.abs(Y(y) - Y(previous)) > height * 2) ctx.moveTo(X(x), Y(y));
        else ctx.lineTo(X(x), Y(y));
        previous = y;
    }
    ctx.stroke();
    for (const result of roots) {
        const active = result === selected;
        ctx.beginPath();
        ctx.arc(X(result.root), Y(0), active ? 6 : 4, 0, Math.PI * 2);
        ctx.fillStyle = color('danger');
        ctx.fill();
        if (active) {
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = color('text');
            ctx.stroke();
        }
    }
    if (hovered !== null && hovered >= 0 && hovered <= 1) {
        const x = (1 - hovered) * xmin + hovered * xmax;
        const y = plot.f(x);
        ctx.strokeStyle = color('text-muted');
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        line(X(x), top, X(x), bottom);
        if (Number.isFinite(y) && y >= ymin && y <= ymax) {
            ctx.fillStyle = color('accent');
            ctx.beginPath(); ctx.arc(X(x), Y(y), 4, 0, Math.PI * 2); ctx.fill();
        }
    }
    ctx.restore();
}

function replaceRows(id, rows) {
    const fragment = document.createDocumentFragment();
    for (const values of rows) {
        const row = document.createElement('tr');
        for (const value of values) row.insertCell().textContent = value;
        fragment.append(row);
    }
    el(id).replaceChildren(fragment);
}

function showIterations() {
    selected = roots[Number(selector.value)] || failedExample;
    replaceRows('steps', (selected?.steps || []).map(step => step.map(format)));
    el('iteration-status').textContent = selected ? messages[selected.status] : 'No iterations to display.';
    draw();
}

function setPlot(f, a, b, scan) {
    const pad = (b - a) * (scan ? 0.02 : 0.16);
    const xmin = Number.isFinite(a - pad) ? a - pad : a;
    const xmax = Number.isFinite(b + pad) && Number.isFinite(b + pad - xmin) ? b + pad : b;
    const domainMin = Number.isFinite(xmax - xmin) ? xmin : a;
    const points = Array.from({ length: 1001 }, (_, i) => {
        const x = (1 - i / 1000) * domainMin + i / 1000 * xmax;
        return [x, f(x)];
    });
    const values = points.map(p => p[1]).filter(Number.isFinite).sort((x, y) => x - y);
    const trim = Math.floor(values.length * 0.02);
    let ymin = Math.min(0, values[trim] ?? -1), ymax = Math.max(0, values[values.length - 1 - trim] ?? 1);
    if (ymin === ymax) { ymin = -1; ymax = 1; }
    if (!Number.isFinite(ymax - ymin)) { ymin *= 0.5; ymax *= 0.5; }
    plot = { f, a, b, x: [domainMin, xmax], y: [ymin, ymax], points };
    hovered = null;
    el('cursor').textContent = hint;
    draw();
}

function calculate(event) {
    event?.preventDefault();
    roots = [];
    failedExample = null;
    plot = null;
    const scan = bolzano.checked;
    setStatus('bolzano-status', scan ? '' : 'Bracket search is off.');
    let count = 0;
    try {
        const f = compileExpression(el('expression').value);
        const a = number(scan ? 'search-a' : 'a'), b = number(scan ? 'search-b' : 'b');
        const tolerance = number('tolerance'), maximum = number('iterations'), limit = scan ? number('limit') : 1;
        if (![a, b, b - a].every(Number.isFinite) || a >= b) {
            throw new Error('Enter a finite interval with start less than end.');
        }
        if (!Number.isFinite(tolerance) || tolerance <= 0 || !Number.isInteger(maximum) ||
            maximum < 1 || maximum > 10000 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new Error('Use a positive tolerance, 1 to 10,000 iterations and up to 100 requested roots.');
        }

        function refine([left, right]) {
            count++;
            const result = bisect(f, left, right, tolerance, maximum);
            if (result.status === 'converged' || result.status === 'exact') {
                roots.push(result);
                return true;
            }
            failedExample ||= result;
            return false;
        }
        if (scan) {
            scanBrackets(f, a, b, number('step'), limit, refine);
            setStatus('bolzano-status', count === 1 ? '1 candidate bracket found.' : count + ' candidate brackets found.');
        } else refine([a, b]);
        const unresolved = count - roots.length;
        const summary = roots.length === 1 ? '1 root found.' : roots.length + ' roots found.';
        setStatus('status', scan
            ? summary + (unresolved ? ' Brackets that did not converge: ' + unresolved + '.' : '')
            : messages[(roots[0] || failedExample).status], !scan && failedExample?.status === 'domain');
        setPlot(f, a, b, scan);
        el('root-count').textContent = roots.length;
    } catch (error) {
        roots = [];
        failedExample = null;
        plot = null;
        el('root-count').textContent = '—';
        el('cursor').textContent = hint;
        setStatus('status', error.message, true);
    }
    replaceRows('roots', roots.map((result, i) => [
        i + 1, result.root.toFixed(6), format(result.a), format(result.b), format(result.error), result.steps.length,
    ]));
    selector.replaceChildren(...roots.map((result, i) => new Option((i + 1) + '  ' + result.root.toFixed(6), i)));
    el('root-picker').hidden = !roots.length;
    showIterations();
}

function syncMode() {
    const scan = bolzano.checked;
    for (const id of ['search-a', 'search-b', 'step', 'limit']) el(id).disabled = !scan;
    for (const id of ['a', 'b']) el(id).disabled = scan;
    el('mode-description').textContent = scan
        ? 'Bisection refines the brackets from the Bolzano search.'
        : 'Bisection uses the manual bracket to find one root.';
}

form.addEventListener('submit', calculate);
bolzano.addEventListener('change', () => {
    syncMode();
    calculate();
});
selector.addEventListener('change', showIterations);
el('example').addEventListener('change', () => {
    const [expression, a, b, searchA, searchB] = examples[el('example').value];
    el('expression').value = expression;
    el('a').value = a;
    el('b').value = b;
    el('search-a').value = searchA;
    el('search-b').value = searchB;
    el('example').value = '';
    calculate();
});

function inspect(event) {
    if (!plot) return;
    const left = canvas.clientWidth > 420 ? 86 : 66;
    hovered = Math.max(0, Math.min(1, (event.offsetX - left) / (canvas.clientWidth - 16 - left)));
    const x = (1 - hovered) * plot.x[0] + hovered * plot.x[1];
    el('cursor').textContent = 'x = ' + format(x) + ' | f(x) = ' + format(plot.f(x));
    draw();
}
canvas.addEventListener('pointermove', inspect);
canvas.addEventListener('pointerleave', () => {
    hovered = null;
    el('cursor').textContent = hint;
    draw();
});
new ResizeObserver(draw).observe(canvas);
document.addEventListener('palettechange', draw);
syncMode();
calculate();
