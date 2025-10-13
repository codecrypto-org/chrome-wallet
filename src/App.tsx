import { useState, useEffect } from 'react'
import './App.css'
import { ethers } from 'ethers'

interface Log {
  type: 'call' | 'event' | 'error' | 'message'
  timestamp: string
  content: string
}

interface TransferSectionProps {
  accounts: string[]
  currentAccountIndex: number
  onTransfer: (toAccountIndex: number, amount: string) => Promise<string | undefined>
}

function TransferSection({ accounts, currentAccountIndex, onTransfer }: TransferSectionProps) {
  const [toAccount, setToAccount] = useState(0)
  const [amount, setAmount] = useState('')
  const [isTransferring, setIsTransferring] = useState(false)
  const [txHash, setTxHash] = useState('')

  // Actualizar cuenta destino cuando cambia la cuenta actual
  useEffect(() => {
    // Seleccionar la siguiente cuenta por defecto
    const nextAccount = (currentAccountIndex + 1) % accounts.length
    setToAccount(nextAccount)
  }, [currentAccountIndex, accounts.length])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!amount || parseFloat(amount) <= 0) {
      alert('Por favor ingresa un monto válido')
      return
    }

    if (toAccount === currentAccountIndex) {
      alert('No puedes transferir a la misma cuenta')
      return
    }

    setIsTransferring(true)
    setTxHash('')

    try {
      const hash = await onTransfer(toAccount, amount)
      if (hash) {
        setTxHash(hash)
        setAmount('')
      }
    } catch (error: any) {
      alert(`Error en transferencia: ${error.message}`)
    } finally {
      setIsTransferring(false)
    }
  }

  return (
    <div className="info-section transfer-section">
      <h3>💸 Transferir entre Cuentas</h3>
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label>Cuenta Destino:</label>
          <select 
            value={toAccount} 
            onChange={(e) => setToAccount(parseInt(e.target.value))}
            disabled={isTransferring}
          >
            {accounts.map((acc, i) => (
              <option 
                key={i} 
                value={i}
                disabled={i === currentAccountIndex}
              >
                Cuenta {i}: {acc.slice(0, 6)}...{acc.slice(-4)}
                {i === currentAccountIndex ? ' (actual)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label>Monto (ETH):</label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.0"
            disabled={isTransferring}
          />
        </div>

        <button 
          type="submit" 
          className="transfer-button"
          disabled={isTransferring}
        >
          {isTransferring ? '⏳ Transfiriendo...' : '💸 Transferir'}
        </button>

        {txHash && (
          <div className="tx-success">
            ✅ Transacción exitosa!
            <br />
            <small>{txHash.slice(0, 20)}...{txHash.slice(-20)}</small>
          </div>
        )}
      </form>
    </div>
  )
}

function App() {
  const [mnemonic, setMnemonic] = useState('')
  const [wallet, setWallet] = useState<ethers.HDNodeWallet | null>(null)
  const [allWallets, setAllWallets] = useState<ethers.HDNodeWallet[]>([])
  const [accounts, setAccounts] = useState<string[]>([])
  const [currentAccountIndex, setCurrentAccountIndex] = useState(0)
  const [balance, setBalance] = useState('0')
  const [chainId, setChainId] = useState('0x7a69') // 31337 en hex (Hardhat)
  const [logs, setLogs] = useState<Log[]>([])
  const [showModal, setShowModal] = useState(false)
  const [modalContent, setModalContent] = useState<any>(null)
  const [modalResolve, setModalResolve] = useState<any>(null)
  const [isLoading, setIsLoading] = useState(true)

  console.log('📱 App renderizado - Estado actual:', { 
    hasWallet: !!wallet, 
    accountsCount: accounts.length, 
    mnemonicLength: mnemonic.length 
  })

  // Escuchar solicitudes de firma desde otras pestañas (via background)
  useEffect(() => {
    const chromeRuntime = (window as any).chrome?.runtime
    if (!chromeRuntime) {
      console.log('ℹ️ chrome.runtime no disponible (modo desarrollo)')
      return
    }

    const handleMessage = (message: any, _sender: any) => {
      console.log('📨 Mensaje recibido en popup:', message)

      // Nuevo: Popup firma y devuelve resultado
      if (message.type === 'SIGN_AND_SEND_REQUEST') {
        console.log('🔔 Solicitud de firma Y envío recibida:', message.method, 'ID:', message.approvalId)
        addLog('event', `Solicitud desde dApp: ${message.method}`)

        const approvalId = message.approvalId
        const requestChainId = message.chainId || chainId

        if (message.method === 'eth_sendTransaction') {
          const tx = message.params[0]
          console.log('💳 Transacción a firmar:', tx)
          
          setModalContent({ type: 'transaction', data: tx })
          setShowModal(true)
          
          setModalResolve(() => async (approved: boolean) => {
            setShowModal(false)
            console.log('Usuario decidió:', approved ? 'Aprobar' : 'Rechazar')
            
            if (!approved) {
              addLog('error', '❌ Transacción rechazada por usuario')
              
              console.log('📤 Usuario rechazó, enviando error...')
              chromeRuntime.sendMessage({
                type: 'SIGN_RESPONSE',
                success: false,
                error: 'User rejected transaction',
                approvalId: approvalId
              }).catch(() => {})
              
              return
            }
            
            // Usuario aprobó - FIRMAR con ethers.js
            try {
              addLog('event', '✅ Usuario aprobó, firmando...')
              console.log('🔑 Wallet actual:', wallet?.address)
              
              // Obtener wallet del storage si no está disponible
              let signingWallet = wallet
              
              if (!signingWallet) {
                console.log('⚠️ Wallet no disponible, derivando del storage...')
                
                // Obtener del storage
                const storage = (window as any).chrome?.storage?.local
                let storedMnemonic: string | null = null
                let accountIndex = 0
                
                if (storage) {
                  // Chrome storage (extensión)
                  const result: any = await new Promise((resolve) => {
                    storage.get(['codecrypto_mnemonic', 'codecrypto_current_account'], resolve)
                  })
                  storedMnemonic = result.codecrypto_mnemonic
                  accountIndex = parseInt(result.codecrypto_current_account || '0')
                } else {
                  // Fallback a localStorage (desarrollo)
                  storedMnemonic = localStorage.getItem('codecrypto_mnemonic')
                  accountIndex = parseInt(localStorage.getItem('codecrypto_current_account') || '0')
                }
                
                if (!storedMnemonic) {
                  throw new Error('Wallet not configured. Please setup your wallet.')
                }
                
                const mnemonicObj = ethers.Mnemonic.fromPhrase(storedMnemonic)
                const path = `m/44'/60'/0'/0/${accountIndex}`
                signingWallet = ethers.HDNodeWallet.fromMnemonic(mnemonicObj, path)
                console.log('✅ Wallet derivada:', signingWallet.address)
              }
              
              console.log('🔑 Firmando con wallet:', signingWallet.address)
              
              const txRpcUrl = requestChainId === '0x7a69' ? 'http://localhost:8545' : 'https://rpc.sepolia.org'
              const txProvider = new ethers.JsonRpcProvider(txRpcUrl)
              const signer = signingWallet.connect(txProvider)
              
              const feeData = await txProvider.getFeeData()
              
              const txRequest = {
                to: tx.to,
                value: tx.value || '0x0',
                data: tx.data || '0x',
                maxFeePerGas: feeData.maxFeePerGas,
                maxPriorityFeePerGas: feeData.maxPriorityFeePerGas
              }
              
              addLog('message', `Gas: maxFee=${feeData.maxFeePerGas}, maxPriority=${feeData.maxPriorityFeePerGas}`)
              
              const txResponse = await signer.sendTransaction(txRequest)
              console.log('✅ TX enviada:', txResponse.hash)
              console.log('✅ TX completa:', txResponse)
              addLog('event', `TX enviada: ${txResponse.hash}`)
              
              const successResponse = {
                success: true,
                result: txResponse.hash,
                approvalId
              }
              
              console.log('📤 Enviando successResponse:', successResponse)
              console.log('📤 txResponse.hash:', txResponse.hash)
              console.log('📤 typeof txResponse.hash:', typeof txResponse.hash)
              console.log('📤 approvalId:', approvalId)
              
              // Solo enviar via sendMessage (sendResponse no funciona con async)
              console.log('📤 Enviando via sendMessage al background...')
              chromeRuntime.sendMessage({
                type: 'SIGN_RESPONSE',
                success: true,
                result: txResponse.hash,
                approvalId: approvalId
              }).then(() => {
                console.log('✅ sendMessage completado exitosamente')
              }).catch((err: any) => {
                console.error('❌ Error en sendMessage:', err)
              })
              
            } catch (error: any) {
              console.error('❌ Error firmando:', error)
              addLog('error', `Error: ${error.message}`)
              
              console.log('📤 Enviando error al background...')
              chromeRuntime.sendMessage({
                type: 'SIGN_RESPONSE',
                success: false,
                error: error.message,
                approvalId: approvalId
              }).catch(() => {})
            }
          })

          return false // Ya no usamos sendResponse
        }

        if (message.method === 'eth_signTypedData_v4') {
          const typedData = JSON.parse(message.params[1] || '{}')
          console.log('✍️ Mensaje a firmar:', typedData)
          
          setModalContent({ type: 'signTypedData', data: typedData, address: message.params[0] })
          setShowModal(true)
          
          setModalResolve(() => async (approved: boolean) => {
            setShowModal(false)
            console.log('Usuario decidió:', approved ? 'Firmar' : 'Rechazar')
            
            if (!approved) {
              addLog('error', '❌ Firma rechazada por usuario')
              
              console.log('📤 Usuario rechazó firma, enviando error...')
              chromeRuntime.sendMessage({
                type: 'SIGN_RESPONSE',
                success: false,
                error: 'User rejected signing',
                approvalId: approvalId
              }).catch(() => {})
              
              return
            }
            
            // Usuario aprobó - FIRMAR con ethers.js
            try {
              addLog('event', '✅ Usuario aprobó, firmando mensaje...')
              console.log('🔑 Wallet actual:', wallet?.address)
              
              // Obtener wallet del storage si no está disponible
              let signingWallet = wallet
              
              if (!signingWallet) {
                console.log('⚠️ Wallet no disponible, derivando del storage...')
                
                // Obtener del storage
                const storage = (window as any).chrome?.storage?.local
                let storedMnemonic: string | null = null
                let accountIndex = 0
                
                if (storage) {
                  // Chrome storage (extensión)
                  const result: any = await new Promise((resolve) => {
                    storage.get(['codecrypto_mnemonic', 'codecrypto_current_account'], resolve)
                  })
                  storedMnemonic = result.codecrypto_mnemonic
                  accountIndex = parseInt(result.codecrypto_current_account || '0')
                } else {
                  // Fallback a localStorage (desarrollo)
                  storedMnemonic = localStorage.getItem('codecrypto_mnemonic')
                  accountIndex = parseInt(localStorage.getItem('codecrypto_current_account') || '0')
                }
                
                if (!storedMnemonic) {
                  throw new Error('Wallet not configured. Please setup your wallet.')
                }
                
                const mnemonicObj = ethers.Mnemonic.fromPhrase(storedMnemonic)
                const path = `m/44'/60'/0'/0/${accountIndex}`
                signingWallet = ethers.HDNodeWallet.fromMnemonic(mnemonicObj, path)
                console.log('✅ Wallet derivada:', signingWallet.address)
              }
              
              console.log('🔑 Firmando mensaje con wallet:', signingWallet.address)
              
              const domain = typedData.domain
              const types = typedData.types
              delete types.EIP712Domain
              const value = typedData.message
              
              const signature = await signingWallet.signTypedData(domain, types, value)
              console.log('✅ Firma generada:', signature)
              console.log('✅ typeof signature:', typeof signature)
              addLog('event', `Mensaje firmado: ${signature}`)
              
              console.log('📤 Enviando firma al background...')
              chromeRuntime.sendMessage({
                type: 'SIGN_RESPONSE',
                success: true,
                result: signature,
                approvalId: approvalId
              }).then(() => {
                console.log('✅ Firma enviada exitosamente')
              }).catch((err: any) => {
                console.error('❌ Error enviando firma:', err)
              })
              
            } catch (error: any) {
              console.error('❌ Error firmando:', error)
              addLog('error', `Error: ${error.message}`)
              
              console.log('📤 Enviando error al background...')
              chromeRuntime.sendMessage({
                type: 'SIGN_RESPONSE',
                success: false,
                error: error.message,
                approvalId: approvalId
              }).catch(() => {})
            }
          })

          return false // Ya no usamos sendResponse
        }
      }

      // Código antiguo SIGN_REQUEST obsoleto - ahora se usa SIGN_AND_SEND_REQUEST
      // Mantener solo para compatibilidad (no debería usarse)

      return false
    }

    chromeRuntime.onMessage.addListener(handleMessage)
    console.log('👂 Listener de mensajes registrado en popup')

    return () => {
      chromeRuntime.onMessage.removeListener(handleMessage)
    }
  }, [])

  // Cargar wallet desde chrome.storage al iniciar
  useEffect(() => {
    const loadWalletFromStorage = async () => {
      try {
        console.log('🔍 Verificando si hay wallet guardada...')
        
        // Usar chrome.storage si está disponible, sino localStorage
        const storage = (window as any).chrome?.storage?.local
        
        if (storage) {
          // Chrome storage (extensión)
          storage.get(['codecrypto_mnemonic', 'codecrypto_accounts', 'codecrypto_current_account', 'codecrypto_chain_id'], (result: any) => {
            console.log('📦 Datos de storage:', result)
            
            if (result.codecrypto_mnemonic) {
              console.log('✅ Wallet encontrada en storage, cargando...')
              
              // Cargar wallet desde el mnemonic guardado
              const savedMnemonic = result.codecrypto_mnemonic
              const savedAccountIndex = parseInt(result.codecrypto_current_account || '0')
              const savedChainId = result.codecrypto_chain_id || '0x7a69'
              
              setMnemonic(savedMnemonic)
              setChainId(savedChainId)
              
              // Recrear wallets
              loadWalletFromMnemonic(savedMnemonic, savedChainId, savedAccountIndex)
            } else {
              console.log('ℹ️ No hay wallet guardada, mostrando formulario')
              setIsLoading(false)
            }
          })
        } else {
          // Fallback a localStorage (desarrollo)
          const savedMnemonic = localStorage.getItem('codecrypto_mnemonic')
          
          if (savedMnemonic) {
            console.log('✅ Wallet encontrada en localStorage, cargando...')
            setMnemonic(savedMnemonic)
            
            const savedAccountIndex = parseInt(localStorage.getItem('codecrypto_current_account') || '0')
            const savedChainId = localStorage.getItem('codecrypto_chain_id') || '0x7a69'
            setChainId(savedChainId)
            
            loadWalletFromMnemonic(savedMnemonic, savedChainId, savedAccountIndex)
          } else {
            console.log('ℹ️ No hay wallet guardada, mostrando formulario')
            setIsLoading(false)
          }
        }
      } catch (error: any) {
        console.error('❌ Error cargando desde storage:', error)
        setIsLoading(false)
      }
    }

    loadWalletFromStorage()
  }, [])

  const addLog = (type: Log['type'], content: string) => {
    const timestamp = new Date().toLocaleTimeString()
    setLogs(prev => [...prev, { type, timestamp, content }])
  }

  // Función para cargar wallet desde mnemonic
  const loadWalletFromMnemonic = (mnemonicPhrase: string, savedChainId?: string, savedAccountIndex?: number) => {
    console.log('🚀 loadWalletFromMnemonic iniciado')
    console.log('Mnemonic recibido:', mnemonicPhrase)
    console.log('Saved account index:', savedAccountIndex)
    console.log('Saved chain ID:', savedChainId)
    
    try {
      const words = mnemonicPhrase.trim().split(/\s+/)
      console.log('Palabras detectadas:', words.length)
      console.log('Palabras:', words)
      
      if (words.length !== 12) {
        console.error('❌ Error: No son 12 palabras')
        addLog('error', 'La frase debe tener exactamente 12 palabras')
        setIsLoading(false)
        return
      }

      // Validar mnemonic
      console.log('Validando mnemonic...')
      const isValid = ethers.Mnemonic.isValidMnemonic(mnemonicPhrase.trim())
      console.log('¿Es válido?', isValid)
      
      if (!isValid) {
        console.error('❌ Mnemonic no válido')
        addLog('error', 'Frase mnemónica no válida')
        setIsLoading(false)
        return
      }

      console.log('✅ Mnemonic válido, creando wallet...')
      
      // Crear objeto Mnemonic
      const mnemonicObj = ethers.Mnemonic.fromPhrase(mnemonicPhrase.trim())
      console.log('Objeto Mnemonic creado')
      
      // Derivar primeras 5 cuentas (path m/44'/60'/0'/0/i)
      const derivedAccounts: string[] = []
      const wallets: ethers.HDNodeWallet[] = []
      
      console.log('Derivando cuentas HD...')
      for (let i = 0; i < 5; i++) {
        const path = `m/44'/60'/0'/0/${i}`
        // Crear wallet desde mnemonic object con el path específico
        const derivedWallet = ethers.HDNodeWallet.fromMnemonic(mnemonicObj, path)
        derivedAccounts.push(derivedWallet.address)
        wallets.push(derivedWallet)
        console.log(`Cuenta ${i} (${path}): ${derivedWallet.address}`)
      }

      console.log('Actualizando estado...')
      
      // Restaurar cuenta guardada si existe
      const accountIndex = savedAccountIndex !== undefined ? savedAccountIndex : 0
      
      // Guardar TODAS las wallets en el estado
      setAllWallets(wallets)
      setWallet(wallets[accountIndex])
      setAccounts(derivedAccounts)
      setCurrentAccountIndex(accountIndex)
      
      if (savedChainId) {
        setChainId(savedChainId)
      }
      
      addLog('event', `Wallet cargado. Cuenta actual: ${derivedAccounts[accountIndex]}`)
      setIsLoading(false)

      console.log('✅ Wallet cargado exitosamente')
      console.log('Inyectando proveedor...')
      
      // Inyectar proveedor con el índice correcto
      injectProvider(wallets, accountIndex)
      
      console.log('✅ Proveedor inyectado')
      
      // Guardar en localStorage para compatibilidad (modo desarrollo)
      localStorage.setItem('codecrypto_wallet_loaded', 'true')
      localStorage.setItem('codecrypto_accounts', JSON.stringify(derivedAccounts))
      localStorage.setItem('codecrypto_current_account', accountIndex.toString())
      localStorage.setItem('codecrypto_chain_id', savedChainId || chainId)
      
      // También actualizar chrome.storage con las cuentas si no están
      const storage = (window as any).chrome?.storage?.local
      if (storage) {
        storage.set({
          codecrypto_accounts: derivedAccounts
        }, () => {
          console.log('✅ Cuentas actualizadas en chrome.storage')
        })
      }
      
      // Emitir evento personalizado para notificar a otras pestañas
      window.dispatchEvent(new CustomEvent('codecrypto_wallet_ready', {
        detail: { accounts: derivedAccounts }
      }))
    } catch (error: any) {
      console.error('❌ Error al cargar wallet:', error)
      console.error('Stack:', error.stack)
      addLog('error', `Error al cargar wallet: ${error.message}`)
      setIsLoading(false)
    }
  }

  // Handler para el botón de cargar wallet (primera vez)
  const handleLoadWallet = () => {
    console.log('🔘 Botón "Cargar Wallet" clickeado')
    
    const words = mnemonic.trim().split(/\s+/)
    if (words.length !== 12) {
      addLog('error', 'La frase debe tener exactamente 12 palabras')
      return
    }

    if (!ethers.Mnemonic.isValidMnemonic(mnemonic.trim())) {
      addLog('error', 'Frase mnemónica no válida')
      return
    }

    // Primero cargar la wallet para derivar las cuentas
    console.log('🔑 Validando y derivando cuentas...')
    
    const mnemonicObj = ethers.Mnemonic.fromPhrase(mnemonic.trim())
    const derivedAccounts: string[] = []
    
    for (let i = 0; i < 5; i++) {
      const path = `m/44'/60'/0'/0/${i}`
      const wallet = ethers.HDNodeWallet.fromMnemonic(mnemonicObj, path)
      derivedAccounts.push(wallet.address)
    }
    
    console.log('✅ Cuentas derivadas:', derivedAccounts)
    
    // Guardar en chrome.storage con las cuentas derivadas
    const storage = (window as any).chrome?.storage?.local
    
    if (storage) {
      console.log('💾 Guardando en chrome.storage...')
      storage.set({
        codecrypto_mnemonic: mnemonic.trim(),
        codecrypto_accounts: derivedAccounts,
        codecrypto_current_account: '0',
        codecrypto_chain_id: chainId
      }, () => {
        console.log('✅ Guardado en chrome.storage')
        loadWalletFromMnemonic(mnemonic.trim())
      })
    } else {
      console.log('💾 Guardando en localStorage...')
      localStorage.setItem('codecrypto_mnemonic', mnemonic.trim())
      localStorage.setItem('codecrypto_accounts', JSON.stringify(derivedAccounts))
      loadWalletFromMnemonic(mnemonic.trim())
    }
  }

  // Inyectar proveedor EIP-1193
  const injectProvider = (wallets: ethers.HDNodeWallet[], initialAccountIndex: number = 0) => {
    console.log('🔧 injectProvider iniciado')
    console.log('Wallets recibidos:', wallets.length)
    console.log('Initial account index:', initialAccountIndex)
    console.log('Chain ID actual:', chainId)
    
    const providerRpcUrl = chainId === '0x7a69' ? 'http://localhost:8545' : 'https://rpc.sepolia.org'
    console.log('RPC URL:', providerRpcUrl)
    
    const provider = new ethers.JsonRpcProvider(providerRpcUrl)
    console.log('Provider creado:', provider)

    let currentWallet = wallets[initialAccountIndex]
    let currentChainId = chainId
    const eventListeners: { [key: string]: Function[] } = {}
    
    console.log('Current wallet:', currentWallet.address)
    console.log('Current account index:', initialAccountIndex)

    const codecrypto = {
      isCodeCrypto: true,
      isMetaMask: false,
      
      request: async ({ method, params }: { method: string; params?: any[] }) => {
        addLog('call', `Método llamado: ${method}`)

        switch (method) {
          case 'eth_requestAccounts':
            addLog('event', 'eth_requestAccounts - Retornando cuentas')
            return [accounts[currentAccountIndex]]

          case 'eth_accounts':
            return [accounts[currentAccountIndex]]

          case 'eth_chainId':
            return currentChainId

          case 'eth_getBalance':
            try {
              const balanceAddress = params?.[0] || accounts[currentAccountIndex]
              const balance = await provider.getBalance(balanceAddress)
              return '0x' + balance.toString(16)
            } catch (error: any) {
              addLog('error', `Error obteniendo balance: ${error.message}`)
              throw error
            }

          case 'eth_sendTransaction':
            return new Promise((resolve, reject) => {
              const tx = params?.[0]
              console.log('💳 Solicitud de transacción:', tx)
              addLog('message', `Transacción a enviar: ${JSON.stringify(tx, null, 2)}`)
              
              setModalContent({
                type: 'transaction',
                data: tx
              })
              setShowModal(true)
              setModalResolve(() => async (approved: boolean) => {
                setShowModal(false)
                if (!approved) {
                  console.log('❌ Usuario rechazó la transacción')
                  addLog('error', 'Transacción rechazada por el usuario')
                  reject(new Error('User rejected transaction'))
                  return
                }

                try {
                  console.log('✅ Usuario aprobó, firmando transacción...')
                  console.log('Wallet activo:', currentWallet.address)
                  
                  // Estimar gas y preparar transacción con EIP-1559
                  const signer = currentWallet.connect(provider)
                  const feeData = await provider.getFeeData()
                  
                  const txRequest = {
                    to: tx.to,
                    value: tx.value || '0x0',
                    data: tx.data || '0x',
                    gasLimit: tx.gas || '0x5208', // 21000
                    maxFeePerGas: feeData.maxFeePerGas,
                    maxPriorityFeePerGas: feeData.maxPriorityFeePerGas,
                  }

                  addLog('message', `Gas estimado - maxFeePerGas: ${feeData.maxFeePerGas}, maxPriorityFeePerGas: ${feeData.maxPriorityFeePerGas}`)

                  const txResponse = await signer.sendTransaction(txRequest)
                  console.log('✅ Transacción enviada:', txResponse.hash)
                  addLog('event', `Transacción enviada: ${txResponse.hash}`)
                  resolve(txResponse.hash)
                } catch (error: any) {
                  console.error('❌ Error firmando transacción:', error)
                  addLog('error', `Error enviando transacción: ${error.message}`)
                  reject(error)
                }
              })
            })

          case 'eth_signTypedData_v4':
            return new Promise((resolve, reject) => {
              const signerAddress = params?.[0]
              const typedData = JSON.parse(params?.[1] || '{}')
              
              addLog('message', `EIP-712 Typed Data: ${JSON.stringify(typedData, null, 2)}`)
              
              setModalContent({
                type: 'signTypedData',
                data: typedData,
                address: signerAddress
              })
              setShowModal(true)
              setModalResolve(() => async (approved: boolean) => {
                setShowModal(false)
                if (!approved) {
                  addLog('error', 'Firma rechazada por el usuario')
                  reject(new Error('User rejected signing'))
                  return
                }

                try {
                  // Firmar con EIP-712
                  const domain = typedData.domain
                  const types = typedData.types
                  delete types.EIP712Domain
                  const value = typedData.message

                  const signature = await currentWallet.signTypedData(domain, types, value)
                  addLog('event', `Mensaje firmado: ${signature}`)
                  resolve(signature)
                } catch (error: any) {
                  addLog('error', `Error firmando mensaje: ${error.message}`)
                  reject(error)
                }
              })
            })

          case 'wallet_switchEthereumChain':
            const newChainId = params?.[0]?.chainId
            if (newChainId) {
              currentChainId = newChainId
              setChainId(newChainId)
              addLog('event', `Red cambiada a chainId: ${newChainId}`)
              
              // Emitir evento chainChanged
              if (eventListeners['chainChanged']) {
                eventListeners['chainChanged'].forEach(fn => fn(newChainId))
              }
            }
            return null

          default:
            addLog('error', `Método no implementado: ${method}`)
            throw new Error(`Method not implemented: ${method}`)
        }
      },

      on: (event: string, callback: Function) => {
        if (!eventListeners[event]) {
          eventListeners[event] = []
        }
        eventListeners[event].push(callback)
        addLog('event', `Listener registrado para: ${event}`)
      },

      removeListener: (event: string, callback: Function) => {
        if (eventListeners[event]) {
          eventListeners[event] = eventListeners[event].filter(fn => fn !== callback)
        }
      },

      // Función interna para cambiar cuenta
      _changeAccount: (index: number) => {
        if (index < accounts.length) {
          currentWallet = wallets[index]
          setCurrentAccountIndex(index)
          setWallet(wallets[index])
          
          const newAccounts = [accounts[index]]
          addLog('event', `Cuenta cambiada a: ${accounts[index]}`)
          
          // Guardar en storage
          const storage = (window as any).chrome?.storage?.local
          if (storage) {
            storage.set({ codecrypto_current_account: index.toString() })
          } else {
            localStorage.setItem('codecrypto_current_account', index.toString())
          }
          
          // Emitir evento accountsChanged
          if (eventListeners['accountsChanged']) {
            eventListeners['accountsChanged'].forEach(fn => fn(newAccounts))
          }
        }
      },

      // Función interna para cambiar red
      _changeChain: (newChainId: string) => {
        currentChainId = newChainId
        setChainId(newChainId)
        addLog('event', `Red cambiada a chainId: ${newChainId}`)
        
        // Guardar en storage
        const storage = (window as any).chrome?.storage?.local
        if (storage) {
          storage.set({ codecrypto_chain_id: newChainId })
        } else {
          localStorage.setItem('codecrypto_chain_id', newChainId)
        }
        
        // Emitir evento chainChanged
        if (eventListeners['chainChanged']) {
          eventListeners['chainChanged'].forEach(fn => fn(newChainId))
        }
      }
    }

    // Inyectar en window
    console.log('Inyectando codecrypto en window...')
    ;(window as any).codecrypto = codecrypto
    console.log('✅ window.codecrypto inyectado:', (window as any).codecrypto)

    // EIP-6963: Anunciar proveedor
    console.log('Emitiendo evento EIP-6963...')
    const announceEvent = new CustomEvent('eip6963:announceProvider', {
      detail: {
        info: {
          uuid: 'codecrypto-wallet-' + Date.now(),
          name: 'CodeCrypto Wallet',
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="%234CAF50"/></svg>',
          rdns: 'io.codecrypto.wallet'
        },
        provider: codecrypto
      }
    })
    
    window.dispatchEvent(announceEvent)
    console.log('✅ Evento EIP-6963 emitido')
    addLog('event', 'EIP-6963: Proveedor anunciado')
    console.log('🎉 injectProvider completado exitosamente')
  }

  // Función para actualizar balance
  const updateBalance = async () => {
    if (!wallet || !accounts.length) return
    
    try {
      const provider = new ethers.JsonRpcProvider(
        chainId === '0x7a69' ? 'http://localhost:8545' : 'https://rpc.sepolia.org'
      )
      const balance = await provider.getBalance(accounts[currentAccountIndex])
      setBalance(ethers.formatEther(balance))
    } catch (error) {
      // Silenciar errores de polling
    }
  }

  // Polling de balance cada 5 segundos
  useEffect(() => {
    if (!wallet || !accounts.length) return

    updateBalance()
    const interval = setInterval(updateBalance, 5000)

    return () => clearInterval(interval)
  }, [wallet, accounts, currentAccountIndex, chainId])

  // Cambiar cuenta
  const changeAccount = (index: number) => {
    console.log('🔄 Cambiando a cuenta:', index)
    console.log('Total wallets disponibles:', allWallets.length)
    console.log('Nueva dirección:', accounts[index])
    
    if (index >= allWallets.length || index < 0) {
      console.error('❌ Índice de cuenta inválido:', index)
      addLog('error', 'Índice de cuenta inválido')
      return
    }
    
    // ✅ ACTUALIZAR el wallet activo
    setWallet(allWallets[index])
    setCurrentAccountIndex(index)
    console.log('✅ Wallet activo actualizado a índice:', index)
    addLog('event', `Cuenta cambiada a: ${accounts[index]}`)
    
    // Actualizar el proveedor interno
    if ((window as any).codecrypto) {
      ;(window as any).codecrypto._changeAccount(index)
    }
    
    // Guardar en storage
    const storage = (window as any).chrome?.storage?.local
    if (storage) {
      storage.set({ codecrypto_current_account: index.toString() }, () => {
        console.log('✅ Cuenta guardada en chrome.storage:', index)
        
        // Emitir evento a través del background script
        const chromeRuntime = (window as any).chrome?.runtime
        if (chromeRuntime) {
          chromeRuntime.sendMessage({
            type: 'ACCOUNT_CHANGED',
            accountIndex: index,
            account: accounts[index]
          }).catch(() => {
            console.log('ℹ️ chrome.runtime no disponible (modo desarrollo)')
          })
        }
      })
    } else {
      localStorage.setItem('codecrypto_current_account', index.toString())
    }
  }

  // Cambiar red
  const changeChain = (newChainId: string) => {
    console.log('🌐 Cambiando a red:', newChainId)
    
    if ((window as any).codecrypto) {
      ;(window as any).codecrypto._changeChain(newChainId)
    }
    
    // Guardar en storage
    const storage = (window as any).chrome?.storage?.local
    if (storage) {
      storage.set({ codecrypto_chain_id: newChainId }, () => {
        console.log('✅ Red guardada en chrome.storage:', newChainId)
        
        // Emitir evento a través del background script
        const chromeRuntime = (window as any).chrome?.runtime
        if (chromeRuntime) {
          chromeRuntime.sendMessage({
            type: 'CHAIN_CHANGED',
            chainId: newChainId
          }).catch(() => {
            console.log('ℹ️ No se pudo enviar mensaje a background')
          })
        }
      })
    } else {
      localStorage.setItem('codecrypto_chain_id', newChainId)
    }
  }

  // Resetear wallet
  const resetWallet = () => {
    console.log('🔄 Reseteando wallet...')
    addLog('event', 'Reseteando wallet...')
    
    // Limpiar proveedor de window
    if ((window as any).codecrypto) {
      delete (window as any).codecrypto
      console.log('✅ Proveedor eliminado de window')
      addLog('event', 'Proveedor window.codecrypto eliminado')
    }
    
    // Limpiar chrome.storage
    const storage = (window as any).chrome?.storage?.local
    
    if (storage) {
      console.log('🗑️ Limpiando chrome.storage...')
      storage.remove(['codecrypto_mnemonic', 'codecrypto_accounts', 'codecrypto_current_account', 'codecrypto_chain_id'], () => {
        console.log('✅ Chrome storage limpiado')
        addLog('event', 'Datos de extensión limpiados')
      })
    } else {
      console.log('🗑️ Limpiando localStorage...')
      localStorage.removeItem('codecrypto_mnemonic')
      localStorage.removeItem('codecrypto_wallet_loaded')
      localStorage.removeItem('codecrypto_accounts')
      localStorage.removeItem('codecrypto_current_account')
      localStorage.removeItem('codecrypto_chain_id')
    }
    
    // Resetear estado (mantener logs para ver el historial)
    setWallet(null)
    setAllWallets([])
    setAccounts([])
    setCurrentAccountIndex(0)
    setBalance('0')
    setChainId('0x7a69')
    setMnemonic('')
    
    console.log('✅ Wallet reseteada - Volviendo a pantalla de entrada')
    addLog('event', '✅ Wallet reseteada - Ingresa un nuevo mnemonic')
  }

  // Transferir entre cuentas
  const handleTransfer = async (toAccountIndex: number, amount: string) => {
    if (!wallet) return

    try {
      console.log('💸 Iniciando transferencia...')
      addLog('message', `Transferencia: ${amount} ETH a Cuenta ${toAccountIndex}`)

      const provider = new ethers.JsonRpcProvider(
        chainId === '0x7a69' ? 'http://localhost:8545' : 'https://rpc.sepolia.org'
      )

      // Obtener el signer de la cuenta actual
      const signer = wallet.connect(provider)

      // Preparar transacción
      const valueWei = ethers.parseEther(amount)
      const toAddress = accounts[toAccountIndex]

      console.log('From:', accounts[currentAccountIndex])
      console.log('To:', toAddress)
      console.log('Amount:', amount, 'ETH')

      // Obtener fee data para EIP-1559
      const feeData = await provider.getFeeData()
      
      const tx = {
        to: toAddress,
        value: valueWei,
        maxFeePerGas: feeData.maxFeePerGas,
        maxPriorityFeePerGas: feeData.maxPriorityFeePerGas,
      }

      addLog('message', `Gas estimado - maxFeePerGas: ${feeData.maxFeePerGas}, maxPriorityFeePerGas: ${feeData.maxPriorityFeePerGas}`)

      // Enviar transacción
      const txResponse = await signer.sendTransaction(tx)
      addLog('event', `Transacción enviada: ${txResponse.hash}`)
      
      console.log('✅ Transacción enviada:', txResponse.hash)
      
      // Esperar confirmación
      addLog('event', 'Esperando confirmación...')
      const receipt = await txResponse.wait()
      
      addLog('event', `✅ Transacción confirmada en bloque ${receipt?.blockNumber}`)
      console.log('✅ Transacción confirmada:', receipt)

      // Actualizar balance
      await updateBalance()

      return txResponse.hash
    } catch (error: any) {
      console.error('❌ Error en transferencia:', error)
      addLog('error', `Error en transferencia: ${error.message}`)
      throw error
    }
  }

  return (
    <div className="app">
      <h1>CodeCrypto Wallet Extension</h1>

      {isLoading ? (
        <div className="wallet-setup-container">
          <div className="wallet-setup">
            <h2>⏳ Cargando wallet...</h2>
            <p style={{ textAlign: 'center', color: '#888' }}>
              Verificando si hay una wallet guardada
            </p>
          </div>
        </div>
      ) : !wallet ? (
        <div className="wallet-setup-container">
          <div className="wallet-setup">
            <h2>Ingresa tu frase de recuperación (12 palabras)</h2>
            <textarea
              value={mnemonic}
              onChange={(e) => {
                console.log('✏️ Mnemonic cambiado:', e.target.value)
                setMnemonic(e.target.value)
              }}
              placeholder="palabra1 palabra2 palabra3 ..."
              rows={3}
            />
            <button onClick={handleLoadWallet}>Cargar Wallet</button>
            
            <div className="mnemonic-hint">
              <p>💡 <strong>Mnemonic de prueba:</strong></p>
              <code 
                onClick={() => {
                  const testMnemonic = 'test test test test test test test test test test test junk'
                  setMnemonic(testMnemonic)
                  console.log('📋 Mnemonic de prueba copiado al campo')
                  addLog('event', 'Mnemonic de prueba cargado')
                }}
                title="Click para usar este mnemonic"
              >
                test test test test test test test test test test test junk
              </code>
            </div>
          </div>
          
          {logs.length > 0 && (
            <div className="logs-section">
              <h3>Historial</h3>
              <div className="logs">
                {logs.map((log, i) => (
                  <div key={i} className={`log log-${log.type}`}>
                    <span className="log-timestamp">[{log.timestamp}]</span>
                    <span className="log-type">[{log.type.toUpperCase()}]</span>
                    <span className="log-content">{log.content}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="wallet-info">
          <div className="wallet-header">
            <button className="reset-button" onClick={resetWallet}>
              🔄 Reset Wallet
            </button>
          </div>
          
          <div className="info-section">
            <h3>Cuenta Actual</h3>
            <p className="address">{accounts[currentAccountIndex]}</p>
            <p className="balance">Balance: {balance} ETH</p>
            
            <div className="account-selector">
              <label>Cambiar cuenta: </label>
              <select 
                value={currentAccountIndex} 
                onChange={(e) => changeAccount(parseInt(e.target.value))}
              >
                {accounts.map((acc, i) => (
                  <option key={i} value={i}>
                    Cuenta {i}: {acc.slice(0, 6)}...{acc.slice(-4)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="info-section">
            <h3>Red</h3>
            <p>Chain ID: {chainId} ({parseInt(chainId, 16)})</p>
            <div className="chain-buttons">
              <button 
                onClick={() => changeChain('0x7a69')}
                disabled={chainId === '0x7a69'}
              >
                Localhost (31337)
              </button>
              <button 
                onClick={() => changeChain('0xaa36a7')}
                disabled={chainId === '0xaa36a7'}
              >
                Sepolia (11155111)
              </button>
            </div>
          </div>

          <TransferSection 
            accounts={accounts}
            currentAccountIndex={currentAccountIndex}
            onTransfer={handleTransfer}
          />

          <div className="logs-section">
            <h3>Logs de Interacción</h3>
            <div className="logs">
              {logs.map((log, i) => (
                <div key={i} className={`log log-${log.type}`}>
                  <span className="log-timestamp">[{log.timestamp}]</span>
                  <span className="log-type">[{log.type.toUpperCase()}]</span>
                  <span className="log-content">{log.content}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal de bloqueo de interacción */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal">
            <h2>Bloqueo de Interacción</h2>
            {modalContent?.type === 'transaction' && (
              <div className="modal-content">
                <h3>Aprobar Transacción</h3>
                <pre>{JSON.stringify(modalContent.data, null, 2)}</pre>
                <div className="modal-buttons">
                  <button onClick={() => modalResolve && modalResolve(true)}>
                    Aprobar
                  </button>
                  <button onClick={() => modalResolve && modalResolve(false)}>
                    Rechazar
                  </button>
                </div>
      </div>
            )}
            {modalContent?.type === 'signTypedData' && (
              <div className="modal-content">
                <h3>Firmar Mensaje (EIP-712)</h3>
                <pre>{JSON.stringify(modalContent.data, null, 2)}</pre>
                <div className="modal-buttons">
                  <button onClick={() => modalResolve && modalResolve(true)}>
                    Firmar
                  </button>
                  <button onClick={() => modalResolve && modalResolve(false)}>
                    Rechazar
        </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
  )
}

export default App
