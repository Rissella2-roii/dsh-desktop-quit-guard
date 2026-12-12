//#region lib/types/desktop-quit-guard.js
/**
 * Desktop quit guard: the window close button asks instead of hiding silently.
 * The question is rendered inside the page by the desktop-quit-guard bundle,
 * so it uses the application's own theme and components. The native prompt
 * below is only a fallback for a page that cannot answer (for example when
 * that bundle is disabled).
 */
let desktopQuitGuardPending = false;
const desktopQuitGuardAskEvent = "dsh-quit-guard";
function desktopQuitGuardPreference() {
	try {
		const document = JSON.parse(readFileSync(join(resolveDshHome(), "desktop-quit-guard.json"), "utf8"));
		return document !== null && typeof document === "object" && document.fullQuit === true;
	} catch {
		return false;
	}
}
function desktopQuitGuardCopy(locale) {
	const language = String(locale.id).toLowerCase();
	if (language.startsWith("zh")) return {
		hideTitle: "关闭 DeepSeek Harness？",
		hideMessage: "要最小化到系统托盘，还是完全关闭？",
		hideDetail: "最小化到托盘后，应用会继续在后台运行，任务不会中断。\n完全关闭会退出应用，正在运行的任务会被中断。",
		quitTitle: "是否完全关闭 DeepSeek Harness？",
		quitDetail: "完全关闭会退出应用，正在运行的任务会被中断。",
		tray: "最小化到托盘",
		quit: "完全关闭"
	};
	return {
		hideTitle: "Close DeepSeek Harness?",
		hideMessage: "Minimize to the system tray, or quit completely?",
		hideDetail: "Minimizing keeps the application and its tasks running in the background.\nQuitting completely stops the application and interrupts running tasks.",
		quitTitle: "Quit DeepSeek Harness completely?",
		quitDetail: "Quitting completely stops the application and interrupts running tasks.",
		tray: "Minimize to tray",
		quit: "Quit completely"
	};
}
async function desktopQuitGuardClose(window, hide) {
	if (desktopQuitGuardPending) {
		if (!window.isDestroyed()) window.focus();
		return;
	}
	desktopQuitGuardPending = true;
	try {
		const fullQuitOnly = desktopQuitGuardPreference();
		const answer = await desktopQuitGuardAsk(window, fullQuitOnly);
		if (answer === "quit") quitWithoutConfirmation();
		else if (answer === "tray" && !fullQuitOnly) hide();
	} catch (error) {
		console.warn("desktop quit guard: prompt unavailable", error);
	} finally {
		desktopQuitGuardPending = false;
	}
}
async function desktopQuitGuardAsk(window, fullQuitOnly) {
	const page = window.webContents;
	if (page === undefined || page.isDestroyed()) return "cancel";
	try {
		await page.executeJavaScript(`(() => {
			window.__dshQuitGuardAnswer = undefined;
			window.__dshQuitGuardMounted = false;
			window.dispatchEvent(new CustomEvent(${JSON.stringify(desktopQuitGuardAskEvent)}, { detail: { fullQuitOnly: ${fullQuitOnly ? "true" : "false"} } }));
			return true;
		})()`, true);
	} catch {
		return desktopQuitGuardNativePrompt(fullQuitOnly);
	}
	let handled = false;
	for (let attempt = 0; attempt < 20 && !handled; attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		if (window.isDestroyed()) return "cancel";
		try {
			handled = await page.executeJavaScript("window.__dshQuitGuardMounted === true", true);
		} catch {
			return "cancel";
		}
	}
	if (!handled) return desktopQuitGuardNativePrompt(fullQuitOnly);
	for (let attempt = 0; attempt < 3600; attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		if (window.isDestroyed()) return "cancel";
		let answer = null;
		try {
			answer = await page.executeJavaScript("window.__dshQuitGuardAnswer ?? null", true);
		} catch {
			return "cancel";
		}
		if (answer === "tray" || answer === "quit" || answer === "cancel") return answer;
	}
	return "cancel";
}
async function desktopQuitGuardNativePrompt(fullQuitOnly) {
	const copy = desktopQuitGuardCopy(currentDesktopLocale());
	const buttons = fullQuitOnly ? [copy.quit] : [copy.tray, copy.quit];
	const result = await dialog.showMessageBox({
		type: fullQuitOnly ? "warning" : "question",
		title: fullQuitOnly ? copy.quitTitle : copy.hideTitle,
		message: fullQuitOnly ? copy.quitTitle : copy.hideMessage,
		detail: fullQuitOnly ? copy.quitDetail : copy.hideDetail,
		buttons,
		defaultId: 0,
		cancelId: -1,
		noLink: true
	});
	if (result.response === 0) return fullQuitOnly ? "quit" : "tray";
	if (result.response === 1 && !fullQuitOnly) return "quit";
	return "cancel";
}
//#endregion
