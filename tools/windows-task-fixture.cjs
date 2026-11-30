// Loaded only by the extracted-package smoke test. Stop at the login boundary.
const path = require('node:path');
const fs = require('node:fs');

const entry = path.join(process.cwd(), 'dist', 'index.js');
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === entry.toLowerCase()) {
    const data = process.env.REWARDS_DATA_DIR;
    const port = fs.readFileSync(path.join(data, 'smoke-port.txt'), 'utf8');
    const target = fs.readFileSync(path.join(data, 'smoke-target.txt'), 'utf8');
    const url = new URL(`http://127.0.0.1:${port}${target}`);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) {
        throw new Error('The smoke test requires a local HTTP fixture');
    }
    const { Login } = require(path.join(process.cwd(), 'dist', 'browser', 'auth', 'Login.js'));
    Login.prototype.login = async function (page, account) {
        if (account.email !== 'package-smoke@example.invalid') {
            throw new Error('The smoke test requires its isolated account');
        }
        await page.route('**/*', route => route.request().url() === url.href ? route.continue() : route.abort());
        const response = await page.goto(url.href, { timeout: 15000 });
        if (response?.status() !== 200 || await page.title() !== 'Rewards package smoke') {
            throw new Error('Packaged browser could not open the test page');
        }
        await page.context().browser().close();
        if (url.searchParams.has('failure')) {
            process.stderr.write('Error: package smoke first error\nError: package smoke later error\n', () => process.exit(23));
        } else {
            process.stdout.write('Packaged browser opened the smoke page\n', () => process.exit(0));
        }
    };
}
