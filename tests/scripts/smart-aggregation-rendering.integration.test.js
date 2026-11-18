import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeFixture } from '../helpers/theme-runtime.js';

const fixtures = [];
afterEach(async () => {
	for (const fixture of fixtures.splice(0)) {
		await fixture.dispose();
	}
});

async function createHarness(initialStorage = {}) {
	const clipboard = { writeText: vi.fn(async () => {}) };
	const fixture = await createRuntimeFixture({
		clipboard,
		extraSource: `window.__aggregationFixture = {
    filterSecrets, getServiceLogo, initSortDropdownOutsideClose, copyNextOTP, copyOTP,
    renderSecrets, renderFilteredSecrets, setLanguage, hideSecretModal, restoreGroupSortPreference,
    restoreSortPreference, restoreViewModePreference, selectViewMode, otpCalculator,
    setSecrets(value) { replaceSecretRecords(value, { source: 'server', accessVerified: true }); },
    getOTPIntervalIds: () => Object.keys(otpIntervals)
  };`,
	});
	fixtures.push(fixture);
	const { window, document } = fixture;
	const localStorage = window.localStorage;
	for (const [key, value] of Object.entries({ language: 'zh-CN', ...initialStorage })) {
		localStorage.setItem(key, value);
	}
	vi.spyOn(localStorage, 'setItem');
	const setInterval = vi.spyOn(window, 'setInterval');
	const clearInterval = vi.spyOn(window, 'clearInterval');
	vi.spyOn(window, 'addEventListener');
	fixture.setClock(50_000);
	const api = window.__aggregationFixture;
	api.setLanguage(initialStorage.language || 'zh-CN');
	const codes = new Map();
	const current = vi.fn(async (account) => codes.get(String(account.id))?.current || '-'.repeat(Number(account.digits) || 6));
	const next = vi.fn(async (account) => codes.get(String(account.id))?.next || '-'.repeat(Number(account.digits) || 6));
	api.otpCalculator.calculateCurrentOTP = current;
	api.otpCalculator.calculateNextOTP = next;
	const runtime = fixture.getThemeRuntime();
	fixture.getOfficialAccountView();
	return {
		getItem: vi.fn((key) => values.get(key) ?? null),
		setItem: vi.fn((key, value) => values.set(key, value)),
	};
}

function createHarness(initialStorage = {}) {
	const page = createPageDocument();
	const localStorage = createStorage(initialStorage);
	const window = {
		addEventListener: vi.fn(),
		innerHeight: 800,
		visualViewport: null,
	};
	const quietConsole = { error: vi.fn(), log: vi.fn(), warn: vi.fn() };
	const source = `
    function escapeHTML(value) {
      return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }
    async function updateOTP() {}
    function startOTPInterval() {}
    function hideSecretModal() {}
    function hideQRModal() {}
    function hideQRScanner() {}
    function hideImportModal() {}
    ${getStateCode()}
    ${getCoreCode()}
    ${getServiceAggregationCode()}
    ${getSearchCode()}
    return {
      filterSecrets,
      initSortDropdownOutsideClose,
      renderFilteredSecrets,
      ${overrides.i18n ? 'setLanguage,' : ''}
      restoreGroupSortPreference,
      restoreSortPreference,
      restoreViewModePreference,
      selectViewMode,
      setSecrets(value) {
        secrets = value;
        filteredSecrets = [...value];
      },
      setOTPIntervals(value) {
        otpIntervals = value;
      },
      getOTPIntervalIds() {
        return Object.keys(otpIntervals);
      }
    };
  `;

	const clearInterval = vi.fn();
	// eslint-disable-next-line no-new-func
	const api = new Function(
		'document',
		'window',
		'localStorage',
		'console',
		'setInterval',
		'clearInterval',
		'setTimeout',
		'clearTimeout',
		'ResizeObserver',
		'requestAnimationFrame',
		'cancelAnimationFrame',
		'performance',
		source,
	)(
		page.document,
		window,
		localStorage,
		quietConsole,
		vi.fn(() => 1),
		clearInterval,
		vi.fn(() => 1),
		vi.fn(),
		undefined,
		undefined,
		undefined,
		{ now: vi.fn(() => 0) },
	);

	return { ...page, api, clearInterval, localStorage, window };
}

function secret(id, name, account = '') {
	return { id, name, account, secret: 'JBSWY3DPEHPK3PXP' };
}

const TEST_SECRETS = [
	secret('google', 'Google', 'owner@example.com'),
	secret('gmail', 'Gmail', 'mail@example.com'),
	secret('microsoft', 'Microsoft', 'admin@example.com'),
	secret('outlook', 'Outlook', 'work@example.com'),
	secret('github', 'GitHub', 'code@example.com'),
];

describe('smart aggregation rendering integration', () => {
	it('renders grouped and flat DOM and removes stale active states during mode changes', async () => {
		const { api, document, flatOption, groupedOption, localStorage } = await createHarness();
		api.restoreSortPreference();
		api.restoreGroupSortPreference();
		api.restoreViewModePreference();
		api.setSecrets(TEST_SECRETS);
		await api.renderFilteredSecrets();

		const list = document.getElementById('secretsList');
		expect(list.classList.contains('is-grouped')).toBe(true);
		expect(list.getAttribute('data-view')).toBe('grouped');
		expect(list.hidden).toBe(false);
		expect(list.style.display).toBe('');
		expect(Array.from(list.querySelectorAll('.service-group-title')).map((node) => node.textContent)).toEqual([
			'Google',
			'Microsoft',
			'其他服务',
		]);
		expect(Array.from(list.querySelectorAll('.service-group-count')).map((node) => node.textContent)).toEqual(['2 个', '2 个', '1 个']);
		expect(list.querySelectorAll('.secret-card')).toHaveLength(TEST_SECRETS.length);
		expect(groupedOption.classList.contains('active')).toBe(true);
		expect(groupedOption.getAttribute('aria-pressed')).toBe('true');
		expect(flatOption.classList.contains('active')).toBe(false);
		expect(flatOption.getAttribute('aria-pressed')).toBe('false');

		await api.selectViewMode('flat');

		expect(list.classList.contains('is-grouped')).toBe(false);
		expect(list.getAttribute('data-view')).toBe('flat');
		expect(list.hidden).toBe(false);
		expect(list.style.display).toBe('');
		expect(list.querySelectorAll('.service-group')).toHaveLength(0);
		expect(list.querySelectorAll('.secret-card')).toHaveLength(TEST_SECRETS.length);
		expect(groupedOption.classList.contains('active')).toBe(false);
		expect(flatOption.classList.contains('active')).toBe(true);
		expect(flatOption.getAttribute('aria-pressed')).toBe('true');
		expect(localStorage.setItem).toHaveBeenCalledWith('2fa-view-mode', 'flat');
	});

	it('renders global search results and per-group matched/total counts from the full list', async () => {
		const { api, document } = await createHarness();
		api.setSecrets(TEST_SECRETS);
		await api.filterSecrets('gmail');

		const list = document.getElementById('secretsList');
		const stats = document.getElementById('searchStats');
		const groupCount = list.querySelector('.service-group-count');
		expect(stats.textContent).toBe('找到 1 个匹配密钥（共 5 个）');
		expect(stats.style.display).toBe('');
		expect(list.querySelectorAll('.service-group')).toHaveLength(1);
		expect(list.querySelector('.service-group-title').textContent).toBe('Google');
		expect(groupCount.textContent).toBe('1 / 2');
		expect(groupCount.getAttribute('aria-label')).toBe('匹配 1 个，共 2 个');
		expect(list.querySelectorAll('.secret-card')).toHaveLength(1);
		expect(list.querySelector('h3').textContent).toBe('Gmail');
	});

	it('closes the sort dropdown with Escape and restores focus to its trigger', () => {
		const { api, document, dropdown, flatOption, trigger, window } = createHarness();
		flatOption.focus();
		dropdown.setAttribute('open', '');
		api.initSortDropdownOutsideClose();

		document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', ctrlKey: false, bubbles: true }));

		expect(dropdown.hasAttribute('open')).toBe(false);
		expect(document.activeElement).toBe(trigger);
		expect(window.addEventListener).toHaveBeenCalledWith('scroll', expect.any(Function), { passive: true });
	});

	it('removes unmatched cards without introducing per-card timers or repeating OTP computations', async () => {
		const h = await createHarness();
		h.api.setSecrets(TEST_SECRETS);
		await h.runtime.otp.refresh();
		const calculations = h.calculations.current.mock.calls.length;
		await h.api.filterSecrets('not-present');
		expect(h.api.getOTPIntervalIds()).toEqual([]);
		expect(h.document.getElementById('secretsList').innerHTML).toBe('');
		expect(h.calculations.current).toHaveBeenCalledTimes(calculations);
		expect(h.setInterval.mock.calls.filter(([, delay]) => delay === 1000)).toHaveLength(1);
	});
});

describe('translated empty states', () => {
	it('keeps an empty vault translated after loading and changing languages', async () => {
		const { api, document } = await createHarness({ language: 'en' }, { i18n: true });
		api.setSecrets([]);
		await api.renderSecrets();

		const emptyState = document.getElementById('emptyState');
		expect(emptyState.querySelector('h3').textContent).toBe('No Keys Yet');
		expect(emptyState.querySelector('p').textContent).toBe('Add your two-factor authentication keys to generate verification codes here');
		expect(emptyState.querySelector('button').textContent).toBe('Add Key');
		emptyState.querySelector('button').click();
		expect(document.getElementById('secretModal').style.display).toBe('flex');
		api.hideSecretModal();

		api.setLanguage('zh-TW');
		expect(emptyState.querySelector('h3').textContent).toBe('尚無金鑰');
		expect(emptyState.querySelector('p').textContent).toBe('新增帳號的雙重驗證金鑰，在此獲取驗證碼');
		expect(emptyState.querySelector('button').textContent).toBe('新增金鑰');

		await api.renderSecrets();
		expect(emptyState.querySelector('h3').textContent).toBe('尚無金鑰');
		api.setLanguage('zh-CN');
		expect(emptyState.querySelector('h3').textContent).toBe('还没有密钥');
		expect(emptyState.querySelector('button').textContent).toBe('添加密钥');
	});

	it('translates unmatched search results and preserves the query when switching languages', async () => {
		const { api, document } = await createHarness({ language: 'en' }, { i18n: true });
		api.setSecrets(TEST_SECRETS);
		document.getElementById('searchInput').value = 'not-present';
		await api.filterSecrets('not-present');

		const emptyState = document.getElementById('emptyState');
		expect(emptyState.querySelector('h3').textContent).toBe('No matching keys found');
		expect(emptyState.querySelector('p').textContent).toBe('Try searching with different keywords');
		expect(emptyState.querySelector('button').textContent).toBe('Clear search');
		expect(typeof emptyState.querySelector('button').onclick).toBe('function');

		api.setLanguage('zh-TW');
		expect(emptyState.querySelector('h3').textContent).toBe('未找到相符的金鑰');
		expect(emptyState.querySelector('p').textContent).toBe('嘗試使用不同的關鍵字搜尋');
		expect(emptyState.querySelector('button').textContent).toBe('清除搜尋');
		expect(document.getElementById('searchInput').value).toBe('not-present');
		expect(document.getElementById('secretsList').style.display).toBe('none');

		emptyState.querySelector('button').click();
		expect(document.getElementById('searchInput').value).toBe('');
		expect(document.querySelectorAll('.secret-card')).toHaveLength(TEST_SECRETS.length);
		api.setSecrets([]);
		await api.filterSecrets('');
		expect(emptyState.querySelector('h3').textContent).toBe('尚無金鑰');
		emptyState.querySelector('button').click();
		expect(document.getElementById('secretModal').style.display).toBe('flex');
		api.hideSecretModal();
	});
});
