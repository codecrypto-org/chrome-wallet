// Content script que inyecta el proveedor y maneja comunicación
(function() {
  console.log('🔧 CodeCrypto Content Script cargado');
  
  // Inyectar el script en el contexto de la página
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('inject.js');
  script.onload = function() {
    console.log('✅ inject.js cargado y ejecutado');
    this.remove();
  };
  (document.head || document.documentElement).appendChild(script);

  // Manejar mensajes desde la página (inject.js)
  window.addEventListener('message', async (event) => {
    // Solo procesar mensajes del mismo origen
    if (event.source !== window) return;
    if (event.data.type !== 'CODECRYPTO_REQUEST') return;

    const { id, method, params } = event.data;
    console.log('📨 Solicitud de página:', method, params);

    try {
      // Reenviar al popup/background para procesamiento
      const response = await chrome.runtime.sendMessage({
        type: 'CODECRYPTO_RPC',
        method: method,
        params: params
      });

      console.log('📬 Respuesta del popup:', response);

      // Enviar respuesta a la página
      window.postMessage({
        type: 'CODECRYPTO_RESPONSE',
        id: id,
        result: response.result,
        error: response.error
      }, '*');

    } catch (error) {
      console.error('❌ Error en RPC:', error);
      
      // Enviar error a la página
      window.postMessage({
        type: 'CODECRYPTO_RESPONSE',
        id: id,
        error: error.message || 'Unknown error'
      }, '*');
    }
  });

  // Escuchar eventos desde el popup (accountsChanged, chainChanged, etc.)
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'CODECRYPTO_EVENT') {
      console.log('📢 Evento desde popup:', message.eventName, message.data);
      
      // Reenviar evento a la página
      window.postMessage({
        type: 'CODECRYPTO_EVENT',
        eventName: message.eventName,
        data: message.data
      }, '*');
    }
  });

  console.log('✅ CodeCrypto Content Script listo');
})();

