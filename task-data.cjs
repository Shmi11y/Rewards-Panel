const path = require('node:path');
const cluster = require('node:cluster');
const { isMainThread } = require('node:worker_threads');

if (isMainThread) {
    const dataDir = path.resolve(process.env.REWARDS_DATA_DIR || path.join(__dirname, 'data'));
    const originalDir = process.cwd();
    const direct = process.env.REWARDS_TASK_DIRECT === '1';
    const network = require('./task-network.cjs');
    const loader = require('./app/dist/util/Load.js');
    network.installRecovery(require('./app/dist/browser/BrowserFunc.js').default);
    const validator = require('./app/dist/util/Validator.js');
    const { installGuards, isHeld } = require('./account-guard.cjs');

    process.env.REWARDS_DATA_DIR = dataDir;
    try {
        // The published engine reads config.json and .env from its working directory.
        process.chdir(dataDir);
        const config = loader.loadConfig();
        const browserChannel = process.env.REWARDS_TASK_BROWSER;
        if (process.platform === 'win32' && ['msedge', 'chrome', 'chromium'].includes(browserChannel)) {
            // The engine caches this configuration for both the main process and workers.
            config.browserChannel = browserChannel;
        }
        config.contintueOnBotWarning = false;
        config.sessionPath = path.resolve(dataDir, config.sessionPath);
        if (process.env.REWARDS_RETRY_ACCOUNT === '1') {
            if (config.humanize) config.humanize.skipWhenCompletedToday = false;
            require('./app/dist/util/Humanize.js').markRunSucceeded = () => {};
        }
        const validateAccounts = validator.validateAccounts;
        let emails = [];
        const heldEmails = new Set();
        // Let the engine parse .env with its normal precedence. Filter the resulting
        // accounts before validation so an unusable paused account cannot block the rest.
        validator.validateAccounts = accounts => {
            emails = accounts.map(account => account.email);
            const selectedAccount = process.env.REWARDS_ONLY_ACCOUNT;
            const actual = emails.map(email => email.toLowerCase());
            if (selectedAccount && (actual.length !== 1 || actual[0] !== selectedAccount.toLowerCase())) {
                throw new Error('单账号任务的账号列表与所选账号不一致，已取消运行');
            }
            const expected = JSON.parse(process.env.REWARDS_SELECTED_ACCOUNTS || 'null');
            const enabled = JSON.parse(process.env.REWARDS_EXPECTED_ACCOUNTS || 'null');
            if (!expected && enabled && JSON.stringify([...actual].sort()) !== JSON.stringify(enabled.sort())) {
                throw new Error('任务账号与当前账号配置不一致，请在面板中重新保存账号设置');
            }
            if (expected && JSON.stringify(actual) !== JSON.stringify(expected)) {
                throw new Error('任务账号列表与所选账号不一致，已取消运行');
            }
            for (const email of emails) {
                if (isHeld(dataDir, email)) heldEmails.add(email);
            }
            return validateAccounts(accounts.filter(account => !heldEmails.has(account.email)));
        };
        let eligible;
        try {
            eligible = loader.loadAccounts();
            if (direct) eligible = network.directAccounts(eligible);
        } finally {
            validator.validateAccounts = validateAccounts;
        }
        // Override the exported loader used by the engine itself, including cluster workers.
        loader.loadAccounts = () => eligible;
        const emit = require('./run-events.cjs').observe(process.env.REWARDS_RUN_EVENTS, emails) ?? (() => {});
        const paths = process.platform === 'win32' && process.env.REWARDS_TASK_BROWSER_PATHS
            ? JSON.parse(process.env.REWARDS_TASK_BROWSER_PATHS) : null;
        const { chromium } = require('./app/node_modules/patchright');
        const launch = chromium.launch.bind(chromium);
        chromium.launch = async (options = {}) => {
            if (direct) {
                options = {...options, args: [...(options.args || []), '--no-proxy-server']};
                delete options.proxy;
            }
            const channel = ['chrome', 'msedge'].includes(options.channel) ? options.channel : 'chromium';
            const useSystemPath = paths && channel !== 'chromium' && !options.executablePath;
            try {
                if (useSystemPath && !paths[channel]) {
                    throw new Error(`browserType.launch: Chromium distribution '${channel}' is not found`);
                }
                const browser = await launch(useSystemPath ? { ...options, executablePath: paths[channel] } : options);
                emit({type: 'browser', channel, launched: true});
                return browser;
            } catch (error) {
                const message = String(error?.message || '');
                const reason = /not found|Executable doesn't exist/i.test(message) ? 'missing'
                    : /missing dependencies/i.test(message) ? 'dependencies' : 'launch_failed';
                emit({type: 'browser', channel, launched: false, reason});
                throw error;
            }
        };
        if (cluster.isPrimary) {
            for (const email of heldEmails) emit({type: 'held', email});
            if (!eligible.length) emit({type: 'run_skipped'});
        }
        if (!eligible.length) process.exit(0);
        installGuards(dataDir, Number(process.env.REWARDS_RUN_ID), emit);
        network.installMobileRecovery(require('./app/dist/util/Http.js').default,
            require('./app/dist/browser/auth/Login.js').Login,
            require('./app/dist/constants/urls.js').URLs.auth.oauthToken, emit);
    } finally {
        process.chdir(originalDir);
    }
}
