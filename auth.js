(() => {
  "use strict";

  const utils = window.FarmUtils;
  if (!utils) {
    return;
  }

  const AUTH_VERSION = 2;
  const DEFAULT_ACCESS_CODE = "Samambaia10";

  const loginBox = document.getElementById("login-box");
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");
  const accessCodeInput = document.getElementById("access-code");
  const useDefaultCodeButton = document.getElementById("use-default-code");

  let authStore = null;

  start();

  async function start() {
    try {
      authStore = loadAuthStore();
      await ensureAccessCodeHash();

      if (hasValidSession()) {
        window.location.href = "app.html";
        return;
      }

      if (loginBox) {
        loginBox.classList.remove("hidden");
      }

      bindEvents();
    } catch (_error) {
      if (loginError) {
        loginError.textContent = "Falha ao iniciar autenticacao local.";
      }
    }
  }

  function bindEvents() {
    if (loginForm) {
      loginForm.addEventListener("submit", onLoginSubmit);
    }

    if (useDefaultCodeButton) {
      useDefaultCodeButton.addEventListener("click", () => {
        if (accessCodeInput) {
          accessCodeInput.value = DEFAULT_ACCESS_CODE;
          accessCodeInput.focus();
        }
      });
    }
  }

  async function onLoginSubmit(event) {
    event.preventDefault();
    clearError();

    const formData = new FormData(loginForm);
    const accessCode = utils.sanitizeText(formData.get("accessCode"), 80);

    if (!accessCode) {
      setError("Informe o codigo de acesso.");
      return;
    }

    try {
      const hash = await createCodeHash(accessCode);
      if (hash !== authStore.accessCodeHash) {
        setError("Codigo invalido.");
        return;
      }

      // Sessao curta em sessionStorage; dados da aplicacao em localStorage.
      utils.saveSession(utils.STORAGE_KEYS.SESSION, {
        authorized: true,
        userId: 1,
        name: "Acesso Local",
        email: "codigo-local",
        loginAt: new Date().toISOString()
      });

      window.location.href = "app.html";
    } catch (_error) {
      setError("Nao foi possivel validar o codigo.");
    }
  }

  async function ensureAccessCodeHash() {
    if (authStore.accessCodeHash) {
      return;
    }

    authStore.accessCodeHash = await createCodeHash(DEFAULT_ACCESS_CODE);
    saveAuthStore(authStore);
  }

  function hasValidSession() {
    const session = utils.loadSession(utils.STORAGE_KEYS.SESSION, null);
    if (session && session.authorized === true) {
      return true;
    }

    if (session && session.userId) {
      return true;
    }

    utils.removeSession(utils.STORAGE_KEYS.SESSION);
    return false;
  }

  async function createCodeHash(code) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("SubtleCrypto indisponivel");
    }
    return utils.hashSHA256(code);
  }

  function loadAuthStore() {
    const stored = utils.loadJSON(utils.STORAGE_KEYS.AUTH, null);

    if (!stored || typeof stored !== "object") {
      return {
        version: AUTH_VERSION,
        accessCodeHash: ""
      };
    }

    return {
      version: AUTH_VERSION,
      accessCodeHash: utils.sanitizeText(stored.accessCodeHash || "", 200)
    };
  }

  function saveAuthStore(value) {
    utils.saveJSON(utils.STORAGE_KEYS.AUTH, value);
  }

  function clearError() {
    if (loginError) {
      loginError.textContent = "";
    }
  }

  function setError(message) {
    if (loginError) {
      loginError.textContent = message;
    }
  }
})();
