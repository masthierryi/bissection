const functions = Object.freeze({
    abs: Math.abs, sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp,
    log: Math.log, ln: Math.log, log10: Math.log10, log2: Math.log2,
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
});

export function compileExpression(source) {
    const input = source.replace(/\.([*/^])/g, '$1').replace(/\*\*/g, '^').trim();
    if (!input || input.length > 500) throw new Error('Enter an expression up to 500 characters long.');
    const scanner = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?|([a-z][a-z0-9]*)|([+*/^()-]))/iy;
    const tokens = [];
    while (scanner.lastIndex < input.length) {
        const index = scanner.lastIndex;
        const token = scanner.exec(input);
        if (!token) throw new Error('Invalid symbol near ' + input.slice(index, index + 10) + '.');
        tokens.push(token[1] ? Number(token[1] + (token[2] || '')) : (token[3] || token[4]).toLowerCase());
    }

    let index = 0;
    const peek = () => tokens[index];
    function expect(value) {
        if (tokens[index++] !== value) throw new Error('Expected “' + value + '” in the expression.');
    }
    function atom() {
        const token = tokens[index++];
        if (typeof token === 'number' && Number.isFinite(token)) return () => token;
        if (token === 'x') return x => x;
        if (token === 'pi') return () => Math.PI;
        if (token === 'e') return () => Math.E;
        if (token === '(' || Object.hasOwn(functions, token)) {
            if (token !== '(') expect('(');
            const value = sum();
            expect(')');
            const fn = functions[token];
            return fn ? x => fn(value(x)) : value;
        }
        throw new Error('Invalid operand or function near “' + (token ?? 'end') + '”.');
    }
    function unary() {
        if (peek() === '+') { index++; return unary(); }
        if (peek() === '-') {
            index++;
            const operand = unary();
            return x => -operand(x);
        }
        const base = atom();
        if (peek() !== '^') return base;
        index++;
        const exponent = unary();
        return x => base(x) ** exponent(x);
    }
    function product() {
        let left = unary();
        while (peek() === '*' || peek() === '/') {
            const operator = tokens[index++], previous = left, right = unary();
            left = operator === '*' ? x => previous(x) * right(x) : x => previous(x) / right(x);
        }
        return left;
    }
    function sum() {
        let left = product();
        while (peek() === '+' || peek() === '-') {
            const operator = tokens[index++], previous = left, right = product();
            left = operator === '+' ? x => previous(x) + right(x) : x => previous(x) - right(x);
        }
        return left;
    }
    const result = sum();
    if (index < tokens.length) throw new Error('Missing operator or extra parentheses.');
    return result;
}

const opposite = (u, v) => (u < 0 && v > 0) || (u > 0 && v < 0);
const signChange = (u, v) => u === 0 || v === 0 || opposite(u, v);

export function bisect(f, a, b, tolerance, maximum) {
    if (![a, b, tolerance, b - a].every(Number.isFinite) || a >= b || tolerance <= 0 ||
        !Number.isInteger(maximum) || maximum < 1) {
        throw new Error('Use a < b, a positive tolerance and an integer iteration limit.');
    }
    const fa = f(a), fb = f(b);
    const result = { fa, fb, a, b, steps: [], root: null, error: null };
    if (![fa, fb].every(Number.isFinite)) return { ...result, status: 'domain' };
    if (fa === 0 || fb === 0) return { ...result, root: fa === 0 ? a : b, error: 0, status: 'exact' };
    if (!opposite(fa, fb)) return { ...result, status: 'same' };

    let leftValue = fa;
    for (let n = 1; n <= maximum; n++) {
        const halfWidth = (b - a) / 2, mid = a + halfWidth, value = f(mid);
        result.steps.push([n, a, b, mid, value, halfWidth]);
        if (!Number.isFinite(value)) return { ...result, status: 'domain' };
        result.root = mid;
        result.error = halfWidth;
        if (value === 0) return { ...result, error: 0, status: 'exact' };
        if (mid === a || mid === b) return { ...result, status: 'precision' };
        if (halfWidth <= tolerance) return { ...result, status: 'converged' };
        if (opposite(leftValue, value)) b = mid;
        else { a = mid; leftValue = value; }
    }
    return { ...result, status: 'limit' };
}

export function scanBrackets(f, a, b, step, limit, accept = () => true) {
    if (!Number.isFinite(step) || step <= 0 || !Number.isInteger(limit) || limit < 1) {
        throw new Error('Use a positive scan step and an integer limit.');
    }
    let fa = f(a), lastEndpoint = null;
    const brackets = [];
    for (let i = 0; a < b && brackets.length < limit; i++) {
        if (i >= 2_000_000) throw new Error('The search reached 2 million steps. Increase the scan step or narrow the search range.');
        const right = Math.min(b, a + step);
        if (right === a) throw new Error('The scan step is smaller than numeric precision in this interval.');
        const fb = f(right), endpoint = fa === 0 ? a : fb === 0 ? right : null;
        if (Number.isFinite(fa) && Number.isFinite(fb) && signChange(fa, fb) &&
            (endpoint === null || endpoint !== lastEndpoint)) {
            const bracket = [a, right];
            if (accept(bracket)) brackets.push(bracket);
            lastEndpoint = endpoint;
        }
        a = right;
        fa = fb;
    }
    return brackets;
}
