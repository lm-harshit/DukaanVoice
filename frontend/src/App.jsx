
import { useEffect, useState } from 'react'
import axios from 'axios'
import {
  LayoutDashboard,
  Package,
  Receipt,
  BarChart3,
  Settings,
  Mic,
  TrendingDown,
  IndianRupee,
  ShoppingBag,
  AlertTriangle,
  Menu,
  X,
  Plus,
  Pencil,
  TrendingUp,
  Store,
  LoaderCircle
} from 'lucide-react'

const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api'

const products = [
  { name: 'चावल', aliases: ['chawal', 'चावल', 'rice'] },
  { name: 'चीनी', aliases: ['chini', 'cheeni', 'चीनी', 'चिनी', 'sugar'] },
  { name: 'आटा', aliases: ['atta', 'aata', 'आटा', 'flour'] },
  { name: 'दाल', aliases: ['dal', 'दाल', 'lentils'] },
  { name: 'तेल', aliases: ['tel', 'तेल', 'oil'] },
  { name: 'नमक', aliases: ['namak', 'नमक', 'salt'] },
  { name: 'दूध', aliases: ['doodh', 'दूध', 'milk'] }
]

const navigation = [
  { name: 'Dashboard', icon: LayoutDashboard },
  { name: 'Inventory', icon: Package },
  { name: 'Transactions', icon: Receipt },
  { name: 'Reports', icon: BarChart3 },
  { name: 'Settings', icon: Settings }
]

const formatCurrency = (amount) =>
  `₹${Number(amount || 0).toLocaleString('en-IN')}`

function formatTransactionTime(time) {
  const date = new Date(time)

  if (isNaN(date.getTime())) {
    return 'Previously recorded'
  }

  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function App() {
  const [activeTab, setActiveTab] = useState('Dashboard')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const [isListening, setIsListening] = useState(false)
  const [voiceText, setVoiceText] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const [parsedTransaction, setParsedTransaction] = useState(null)
  const [isSaving, setIsSaving] = useState(false)

  const [inventory, setInventory] = useState([])
  const [recentTransactions, setRecentTransactions] = useState([])
  const [isLoading, setIsLoading] = useState(true)

  const [isUpdatingStock, setIsUpdatingStock] = useState(false)

  // Load inventory and transactions from backend
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [inventoryResponse, transactionsResponse] =
          await Promise.all([
            axios.get(`${API_URL}/inventory`),
            axios.get(`${API_URL}/transactions`)
          ])

        setInventory(inventoryResponse.data)
        setRecentTransactions(transactionsResponse.data)
      } catch (error) {
        console.error('Failed to load shop data:', error)
        setVoiceError(
          'Could not connect to the backend. Please start the server.'
        )
      } finally {
        setIsLoading(false)
      }
    }

    fetchData()
  }, [])

  // Dashboard calculations
  const lowStockItems = inventory.filter(
    item => item.stock <= item.threshold
  )

  const totalSales = recentTransactions
    .filter(item => item.type === 'Sale')
    .reduce((sum, item) => sum + Number(item.amount), 0)

  const totalPurchases = recentTransactions
    .filter(item => item.type === 'Purchase')
    .reduce((sum, item) => sum + Number(item.amount), 0)

  const totalExpenses = recentTransactions
    .filter(item => item.type === 'Expense')
    .reduce((sum, item) => sum + Number(item.amount), 0)

  const totalOrders = recentTransactions.filter(
    item => item.type === 'Sale'
  ).length

  // This is cash flow, not accounting profit.
  const netCashFlow = totalSales - totalPurchases - totalExpenses

  const stats = [
    {
      title: 'Recorded Sales',
      value: formatCurrency(totalSales),
      description: 'Total sales recorded',
      icon: IndianRupee,
      color: 'text-green-700',
      background: 'bg-green-50'
    },
    {
      title: 'Total Orders',
      value: totalOrders,
      description: 'Recorded sales',
      icon: ShoppingBag,
      color: 'text-blue-700',
      background: 'bg-blue-50'
    },
    {
      title: 'Expenses',
      value: formatCurrency(totalExpenses),
      description: 'Total expenses recorded',
      icon: TrendingDown,
      color: 'text-orange-700',
      background: 'bg-orange-50'
    },
    {
      title: 'Low Stock Items',
      value: lowStockItems.length,
      description: lowStockItems.length > 0
        ? 'Requires attention'
        : 'Inventory looks good',
      icon: AlertTriangle,
      color: lowStockItems.length > 0
        ? 'text-red-600'
        : 'text-green-700',
      background: lowStockItems.length > 0
        ? 'bg-red-50'
        : 'bg-green-50'
    }
  ]

  // Voice transaction parser
  const understandTransaction = () => {
    if (!voiceText.trim()) {
      setVoiceError('Please speak or enter a transaction first.')
      return
    }

    const normalizedText = voiceText.toLowerCase()
      .replace(/15 सो/g, '1500')
      .replace(/पंद्रह सौ/g, '1500')
      .replace(/बीच का|बेचा|बेचे|बेच/g, 'बेचा')

    const quantityMatch = normalizedText.match(
      /(\d+(?:\.\d+)?)\s*(किलो|किग्रा|kg|ग्राम|लीटर|लिटर|पैकेट|पीस)\s+(.+?)\s+\d+(?:\.\d+)?\s*(?:रुपये|रुपए|रुपया|रु|rupees|rupaye|rs\.?|₹)/i
    )

    const amountMatch =
      normalizedText.match(/₹\s*(\d+(?:\.\d+)?)/i) ||
      normalizedText.match(
        /(\d+(?:\.\d+)?)\s*(?:रुपये|रुपए|रुपया|रु|rupees|rupaye|rs\.?)/i
      ) ||
      normalizedText.match(/(\d+(?:\.\d+)?)(?!.*\d)/)

    let action = 'Sale'

    if (
      /खरीदा|खरीदे|खरीद|kharida|khareeda|bought|purchase/i.test(
        normalizedText
      )
    ) {
      action = 'Purchase'
    }

    if (
      /दिया|दिए|भरा|भुगतान|paid|payment|bill|expense|rent/i.test(
        normalizedText
      )
    ) {
      action = 'Expense'
    }

    let product = 'Not recognized'
    let quantity = 'Not recognized'

    if (action === 'Expense') {
      product = normalizedText
        .replace(/\d+(?:\.\d+)?/g, '')
        .replace(
          /रुपये|रुपए|रुपया|रु|rupees|rupaye|rs\.?|₹/gi,
          ''
        )
        .replace(
          /आज|दिया|दिए|भरा|भुगतान|paid|payment|bill|expense/gi,
          ''
        )
        .trim()

      quantity = 'N/A'
    }

    if (quantityMatch) {
      quantity = `${quantityMatch[1]} ${quantityMatch[2]}`

      const spokenProduct = quantityMatch[3].toLowerCase()

      const matchedProduct = products.find(item =>
        item.aliases.some(alias =>
          spokenProduct.includes(alias.toLowerCase())
        )
      )

      product = matchedProduct
        ? matchedProduct.name
        : 'Not recognized'
    }

    setParsedTransaction({
      action,
      product,
      quantity,
      amount: amountMatch
        ? `₹${amountMatch[1]}`
        : 'Not recognized'
    })

    setVoiceError('')
  }

  // Save transaction
  const saveTransaction = async () => {
    if (!parsedTransaction || isSaving) return

    if (
      parsedTransaction.product === 'Not recognized' ||
      (
        parsedTransaction.action !== 'Expense' &&
        parsedTransaction.quantity === 'Not recognized'
      ) ||
      parsedTransaction.amount === 'Not recognized'
    ) {
      alert('Please check the transaction details before saving.')
      return
    }

    const amount = Number(
      parsedTransaction.amount.replace(/[₹,]/g, '')
    )

    const quantity = parseFloat(parsedTransaction.quantity)

    if (!Number.isFinite(amount) || amount <= 0) {
      alert('Please enter a valid amount.')
      return
    }

    const newTransaction = {
      name: parsedTransaction.action === 'Expense'
        ? parsedTransaction.product
        : `${parsedTransaction.product} - ${parsedTransaction.quantity}`,
      amount,
      type: parsedTransaction.action,
      product: parsedTransaction.product,
      quantity: parsedTransaction.action === 'Expense'
        ? null
        : quantity
    }

    setIsSaving(true)

    try {
      const response = await axios.post(
        `${API_URL}/transactions`,
        newTransaction
      )

      setInventory(response.data.inventory)

      setRecentTransactions(prev => [
        response.data.transaction,
        ...prev
      ])

      setParsedTransaction(null)
      setVoiceText('')
      setVoiceError('')

      alert('Transaction saved successfully!')
    } catch (error) {
      alert(
        error.response?.data?.message ||
        'Could not save transaction. Please try again.'
      )
    } finally {
      setIsSaving(false)
    }
  }

  // Update existing stock
  const updateStock = async (productName, newStock) => {
    const stock = Number(newStock)

    if (!Number.isFinite(stock) || stock < 0) {
      alert('Please enter a valid stock quantity.')
      return
    }

    setIsUpdatingStock(true)

    try {
      const response = await axios.put(
        `${API_URL}/inventory/${encodeURIComponent(productName)}`,
        { stock }
      )

      setInventory(response.data.inventory)
      alert('Stock updated successfully!')
    } catch (error) {
      alert(
        error.response?.data?.message ||
        'Could not update stock. Please try again.'
      )
    } finally {
      setIsUpdatingStock(false)
    }
  }

  // Add new inventory product
  const addProduct = async (name, stock, unit, threshold) => {
    try {
      const response = await axios.post(
        `${API_URL}/inventory`,
        {
          name,
          stock: Number(stock),
          unit,
          threshold: Number(threshold)
        }
      )

      setInventory(response.data.inventory)
      alert('Product added successfully!')
    } catch (error) {
      alert(
        error.response?.data?.message ||
        'Could not add product. Please try again.'
      )
    }
  }

  // Start browser speech recognition
  const startListening = () => {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition

    if (!SpeechRecognition) {
      setVoiceError(
        'Speech recognition is not supported. Please use Chrome.'
      )
      return
    }

    if (isListening) return

    const recognition = new SpeechRecognition()

    recognition.lang = 'hi-IN'
    recognition.continuous = false
    recognition.interimResults = false

    recognition.onstart = () => {
      setIsListening(true)
      setVoiceError('')
      setVoiceText('')
      setParsedTransaction(null)
    }

    recognition.onresult = (event) => {
      setVoiceText(event.results[0][0].transcript)
    }

    recognition.onerror = () => {
      setVoiceError(
        'Could not recognize speech. Please try again.'
      )
    }

    recognition.onend = () => {
      setIsListening(false)
    }

    try {
      recognition.start()
    } catch (error) {
      setIsListening(false)
      setVoiceError('Could not start the microphone. Try again.')
    }
  }

  const selectTab = (tab) => {
    setActiveTab(tab)
    setMobileMenuOpen(false)
  }

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })

  // Shared navigation content
  const NavigationLinks = ({ mobile = false }) => (
    <nav className="space-y-2">
      {navigation.map(item => {
        const Icon = item.icon
        const isActive = activeTab === item.name

        return (
          <button
            key={item.name}
            onClick={() => selectTab(item.name)}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
              isActive
                ? 'bg-green-50 text-green-700'
                : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
            }`}
          >
            <Icon size={19} />
            {item.name}
          </button>
        )
      })}
    </nav>
  )

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex">

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 bg-white border-r border-slate-200 p-6 flex-col">
        <div className="flex items-center gap-3">
          <div className="bg-green-700 text-white p-2.5 rounded-xl">
            <Store size={23} />
          </div>

          <div>
            <h1 className="text-xl font-bold text-green-700">
              DukaanVoice
            </h1>
            <p className="text-xs text-slate-400">
              Your Shop, Your Voice
            </p>
          </div>
        </div>

        <div className="mt-10">
          <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-4">
            Workspace
          </p>
          <NavigationLinks />
        </div>

        <div className="mt-auto rounded-2xl bg-green-50 border border-green-100 p-4">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-green-500 rounded-full" />
            <p className="text-sm font-semibold text-green-800">
              Voice Assistant
            </p>
          </div>

          <p className="text-xs text-green-700 mt-2 leading-relaxed">
            Manage your shop by speaking naturally in Hindi.
          </p>
          <p className="text-xs text-green-600 mt-3 font-medium">
            Ready to help
          </p>
        </div>
      </aside>

      {/* Mobile Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            aria-label="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
            className="absolute inset-0 bg-slate-900/40"
          />

          <aside className="relative w-72 max-w-[85%] h-full bg-white p-6 shadow-xl flex flex-col">
            <div className="flex items-center justify-between mb-10">
              <div>
                <h1 className="text-xl font-bold text-green-700">
                  DukaanVoice
                </h1>
                <p className="text-xs text-slate-400">
                  Your Shop, Your Voice
                </p>
              </div>

              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100"
                aria-label="Close menu"
              >
                <X size={21} />
              </button>
            </div>

            <NavigationLinks mobile />
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-28">

        {/* Header */}
        <header className="flex justify-between items-center gap-4 mb-8">
          <div className="min-w-0">
            <p className="text-sm text-slate-500">
              {today}
            </p>

            <h2 className="text-2xl sm:text-3xl font-bold mt-1">
              {activeTab}
            </h2>

            <p className="text-sm text-slate-500 mt-1">
              Welcome back, Shop Owner!
            </p>
          </div>

          <button
            onClick={() => setMobileMenuOpen(true)}
            className="md:hidden bg-white border border-slate-200 rounded-xl p-3 hover:bg-slate-50"
            aria-label="Open navigation"
          >
            <Menu size={21} />
          </button>

          <div className="hidden md:flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
            <div className="w-2 h-2 bg-green-500 rounded-full" />
            <span className="text-sm text-slate-600">
              Shop active
            </span>
          </div>
        </header>

        {/* Loading State */}
        {isLoading ? (
          <div className="bg-white rounded-2xl border border-slate-100 p-12 flex flex-col items-center justify-center">
            <LoaderCircle
              className="animate-spin text-green-700"
              size={32}
            />
            <p className="text-sm text-slate-500 mt-4">
              Loading your shop data...
            </p>
          </div>
        ) : (
          <>
            {/* Dashboard */}
            {activeTab === 'Dashboard' && (
              <>
                <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  {stats.map(stat => {
                    const Icon = stat.icon

                    return (
                      <div
                        key={stat.title}
                        className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow"
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <p className="text-sm text-slate-500">
                              {stat.title}
                            </p>

                            <h3 className="text-2xl font-bold mt-3">
                              {stat.value}
                            </h3>
                          </div>

                          <div className={`p-3 rounded-xl ${stat.background}`}>
                            <Icon size={21} className={stat.color} />
                          </div>
                        </div>

                        <p className="text-xs text-slate-400 mt-3">
                          {stat.description}
                        </p>
                      </div>
                    )
                  })}
                </section>

                <section className="grid grid-cols-1 xl:grid-cols-3 gap-5 mt-6">

                  {/* Recent Transactions */}
                  <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
                    <div className="flex justify-between items-center">
                      <div>
                        <h3 className="font-semibold text-lg">
                          Recent Transactions
                        </h3>
                        <p className="text-sm text-slate-500 mt-1">
                          Your latest shop activity
                        </p>
                      </div>

                      <button
                        onClick={() => selectTab('Transactions')}
                        className="text-sm text-green-700 font-medium hover:text-green-800"
                      >
                        View all
                      </button>
                    </div>

                    <div className="mt-6">
                      {recentTransactions.length > 0 ? (
                        recentTransactions.slice(0, 5).map((transaction, index) => (
                          <div
                            key={`${transaction.name}-${index}`}
                            className="flex justify-between items-center gap-3 py-4 border-b border-slate-100 last:border-0"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">
                                {transaction.name}
                              </p>
                              <p className="text-xs text-slate-400 mt-1">
                                {formatTransactionTime(transaction.time)}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <p className="text-sm font-semibold">
                                {formatCurrency(transaction.amount)}
                              </p>
                              <p className={`text-xs mt-1 ${
                                transaction.type === 'Sale'
                                  ? 'text-green-600'
                                  : transaction.type === 'Purchase'
                                  ? 'text-blue-600'
                                  : 'text-orange-600'
                              }`}>
                                {transaction.type}
                              </p>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="text-center text-sm text-slate-400 py-10">
                          No transactions recorded yet.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Insights */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
                    <h3 className="font-semibold text-lg">
                      Shop Insights
                    </h3>

                    <p className="text-sm text-slate-500 mt-1">
                      Helpful updates about your shop
                    </p>

                    <div className="mt-5 bg-orange-50 border border-orange-100 rounded-xl p-4">
                      <div className="flex items-center gap-2">
                        <AlertTriangle size={17} className="text-orange-600" />
                        <p className="text-sm font-semibold text-orange-800">
                          Low Stock Alert
                        </p>
                      </div>

                      {lowStockItems.length > 0 ? (
                        <div className="mt-3 space-y-2">
                          {lowStockItems.map(item => (
                            <p
                              key={item.name}
                              className="text-xs text-orange-700"
                            >
                              {item.name}: {item.stock} {item.unit} remaining
                            </p>
                          ))}

                          <button
                            onClick={() => selectTab('Inventory')}
                            className="text-xs font-semibold text-orange-800 mt-2 hover:underline"
                          >
                            Review inventory →
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-green-700 mt-2">
                          All products are sufficiently stocked!
                        </p>
                      )}
                    </div>

                    <div className="mt-4 bg-green-50 border border-green-100 rounded-xl p-4">
                      <div className="flex items-center gap-2">
                        <TrendingUp size={17} className="text-green-700" />
                        <p className="text-sm font-semibold text-green-800">
                          Sales Overview
                        </p>
                      </div>

                      <p className="text-xs text-green-700 mt-2">
                        {totalOrders} sales recorded with a total value of{' '}
                        {formatCurrency(totalSales)}.
                      </p>
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* Inventory */}
            {activeTab === 'Inventory' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
                  <div>
                    <h3 className="text-lg font-semibold">
                      Shop Inventory
                    </h3>
                    <p className="text-sm text-slate-500 mt-1">
                      Manage products and available stock
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3">
                    <span className="text-sm text-slate-500">
                      {inventory.length} Products
                    </span>

                    <button
                      onClick={() => {
                        const name = window.prompt('Enter product name:')
                        if (!name || !name.trim()) return

                        const stock = window.prompt('Enter initial stock:')
                        if (stock === null || stock.trim() === '') return

                        const unit = window.prompt(
                          'Enter unit (kg, L, packets, etc.):'
                        )
                        if (!unit || !unit.trim()) return

                        const threshold = window.prompt(
                          'Enter low-stock threshold:'
                        )
                        if (threshold === null || threshold.trim() === '') return

                        if (
                          !Number.isFinite(Number(stock)) ||
                          Number(stock) < 0 ||
                          !Number.isFinite(Number(threshold)) ||
                          Number(threshold) < 0
                        ) {
                          alert('Stock and threshold must be valid non-negative numbers.')
                          return
                        }

                        addProduct(name, stock, unit, threshold)
                      }}
                      className="flex items-center gap-2 bg-green-700 hover:bg-green-800 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors"
                    >
                      <Plus size={17} />
                      Add Product
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-3 px-2 font-medium">Product</th>
                        <th className="py-3 px-2 font-medium">Available Stock</th>
                        <th className="py-3 px-2 font-medium">Status</th>
                        <th className="py-3 px-2 font-medium text-right">Action</th>
                      </tr>
                    </thead>

                    <tbody>
                      {inventory.map(item => (
                        <tr
                          key={item.name}
                          className="border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors"
                        >
                          <td className="py-4 px-2 font-medium">
                            {item.name}
                          </td>

                          <td className="py-4 px-2">
                            {item.stock} {item.unit}
                          </td>

                          <td className="py-4 px-2">
                            {item.stock <= item.threshold ? (
                              <span className="bg-red-50 text-red-600 px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap">
                                Low Stock
                              </span>
                            ) : (
                              <span className="bg-green-50 text-green-700 px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap">
                                In Stock
                              </span>
                            )}
                          </td>

                          <td className="py-4 px-2 text-right">
                            <button
                              disabled={isUpdatingStock}
                              onClick={() => {
                                const newStock = window.prompt(
                                  `Enter new stock for ${item.name}:`,
                                  item.stock
                                )

                                if (
                                  newStock !== null &&
                                  newStock.trim() !== ''
                                ) {
                                  updateStock(item.name, newStock)
                                }
                              }}
                              className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 px-3 py-2 rounded-lg text-xs font-medium hover:bg-blue-100 disabled:opacity-50"
                            >
                              <Pencil size={13} />
                              Edit Stock
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {inventory.length === 0 && (
                    <p className="text-center text-slate-400 py-10">
                      No products found. Add your first product.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Transactions */}
            {activeTab === 'Transactions' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
                <div className="mb-6">
                  <h3 className="text-lg font-semibold">
                    All Transactions
                  </h3>
                  <p className="text-sm text-slate-500 mt-1">
                    Complete history of your shop transactions
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-3 px-2 font-medium">Product / Description</th>
                        <th className="py-3 px-2 font-medium">Time</th>
                        <th className="py-3 px-2 font-medium">Type</th>
                        <th className="py-3 px-2 font-medium text-right">Amount</th>
                      </tr>
                    </thead>

                    <tbody>
                      {recentTransactions.map((transaction, index) => (
                        <tr
                          key={`${transaction.name}-${index}`}
                          className="border-b border-slate-100 last:border-0"
                        >
                          <td className="py-4 px-2 font-medium">
                            {transaction.name}
                          </td>

                          <td className="py-4 px-2 text-slate-500 whitespace-nowrap">
                            {formatTransactionTime(transaction.time)}
                          </td>

                          <td className="py-4 px-2">
                            <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                              transaction.type === 'Sale'
                                ? 'bg-green-50 text-green-700'
                                : transaction.type === 'Purchase'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-orange-50 text-orange-700'
                            }`}>
                              {transaction.type}
                            </span>
                          </td>

                          <td className="py-4 px-2 text-right font-semibold whitespace-nowrap">
                            {formatCurrency(transaction.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {recentTransactions.length === 0 && (
                    <p className="text-center text-slate-400 py-10">
                      No transactions recorded yet.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Reports */}
            {activeTab === 'Reports' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  {[
                    {
                      label: 'Total Sales',
                      amount: totalSales,
                      color: 'text-green-700'
                    },
                    {
                      label: 'Total Purchases',
                      amount: totalPurchases,
                      color: 'text-blue-700'
                    },
                    {
                      label: 'Total Expenses',
                      amount: totalExpenses,
                      color: 'text-orange-600'
                    },
                    {
                      label: 'Net Cash Flow',
                      amount: netCashFlow,
                      color: netCashFlow >= 0
                        ? 'text-green-700'
                        : 'text-red-600'
                    }
                  ].map(item => (
                    <div
                      key={item.label}
                      className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm"
                    >
                      <p className="text-sm text-slate-500">
                        {item.label}
                      </p>

                      <h3 className={`text-2xl font-bold mt-3 ${item.color}`}>
                        {formatCurrency(item.amount)}
                      </h3>
                    </div>
                  ))}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
                  <h3 className="text-lg font-semibold">
                    Transaction Breakdown
                  </h3>

                  <p className="text-sm text-slate-500 mt-1">
                    Summary of all recorded transactions
                  </p>

                  <div className="mt-7 space-y-6">
                    {[
                      {
                        label: 'Sales',
                        amount: totalSales,
                        color: 'bg-green-500'
                      },
                      {
                        label: 'Purchases',
                        amount: totalPurchases,
                        color: 'bg-blue-500'
                      },
                      {
                        label: 'Expenses',
                        amount: totalExpenses,
                        color: 'bg-orange-500'
                      }
                    ].map(item => {
                      const maxAmount = Math.max(
                        totalSales,
                        totalPurchases,
                        totalExpenses,
                        1
                      )

                      const percentage = (item.amount / maxAmount) * 100

                      return (
                        <div key={item.label}>
                          <div className="flex justify-between text-sm mb-2">
                            <span className="font-medium text-slate-700">
                              {item.label}
                            </span>

                            <span className="font-semibold">
                              {formatCurrency(item.amount)}
                            </span>
                          </div>

                          <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
                            <div
                              className={`${item.color} h-3 rounded-full transition-all`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Settings */}
            {activeTab === 'Settings' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <h3 className="text-lg font-semibold">
                  Settings
                </h3>

                <p className="text-sm text-slate-500 mt-1">
                  DukaanVoice prototype information
                </p>

                <div className="mt-6 divide-y divide-slate-100">
                  <div className="py-4 flex justify-between items-center gap-4">
                    <div>
                      <p className="text-sm font-medium">Application</p>
                      <p className="text-xs text-slate-500 mt-1">
                        DukaanVoice
                      </p>
                    </div>
                    <span className="text-xs text-green-700 bg-green-50 px-3 py-1 rounded-full">
                      Active
                    </span>
                  </div>

                  <div className="py-4">
                    <p className="text-sm font-medium">Voice Recognition</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Browser speech recognition using Hindi (hi-IN).
                    </p>
                  </div>

                  <div className="py-4">
                    <p className="text-sm font-medium">Data Storage</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Express backend with JSON file persistence.
                    </p>
                  </div>

                  <div className="py-4">
                    <p className="text-sm font-medium">Prototype Version</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Hackathon MVP
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Voice Assistant Panel */}
        {(isListening || voiceText || voiceError || parsedTransaction) && (
          <div className="fixed bottom-24 right-4 sm:right-6 w-[calc(100%-2rem)] sm:w-96 max-h-[65vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 z-40">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-semibold text-lg">
                  DukaanVoice Assistant
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Speak naturally to record a transaction
                </p>
              </div>

              <button
                onClick={() => {
                  setVoiceText('')
                  setVoiceError('')
                  setParsedTransaction(null)
                }}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"
                aria-label="Close assistant"
              >
                <X size={18} />
              </button>
            </div>

            {isListening && (
              <div className="mt-4 bg-green-50 rounded-xl p-4 flex items-center gap-3">
                <div className="w-3 h-3 bg-green-500 rounded-full animate-pulse" />
                <p className="text-sm text-green-700 font-medium">
                  Listening... Speak now
                </p>
              </div>
            )}

            {voiceText && (
              <div className="mt-4 bg-green-50 rounded-xl p-4">
                <p className="text-xs text-green-700 font-semibold tracking-wide">
                  RECOGNIZED SPEECH
                </p>

                <textarea
                  value={voiceText}
                  onChange={e => setVoiceText(e.target.value)}
                  className="w-full mt-3 p-3 rounded-lg border border-green-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
                  rows={3}
                  placeholder="Edit recognized speech if needed..."
                />

                <button
                  onClick={understandTransaction}
                  className="mt-3 w-full bg-green-700 hover:bg-green-800 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition-colors"
                >
                  Understand Transaction
                </button>
              </div>
            )}

            {parsedTransaction && (
              <>
                <div className="mt-4 border border-slate-200 rounded-xl p-4">
                  <h4 className="font-semibold mb-3">
                    Transaction Details
                  </h4>

                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Action</span>
                      <strong>{parsedTransaction.action}</strong>
                    </div>

                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Product</span>
                      <strong>{parsedTransaction.product}</strong>
                    </div>

                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Quantity</span>
                      <strong>{parsedTransaction.quantity}</strong>
                    </div>

                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Amount</span>
                      <strong>{parsedTransaction.amount}</strong>
                    </div>
                  </div>
                </div>

                <button
                  onClick={saveTransaction}
                  disabled={isSaving}
                  className="w-full mt-4 bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  {isSaving && (
                    <LoaderCircle size={17} className="animate-spin" />
                  )}
                  {isSaving
                    ? 'Saving...'
                    : 'Confirm & Save Transaction'}
                </button>
              </>
            )}

            {voiceError && (
              <p className="text-red-600 text-sm mt-3 bg-red-50 rounded-lg p-3">
                {voiceError}
              </p>
            )}
          </div>
        )}

        {/* Floating Voice Button */}
        <section className="fixed bottom-5 right-4 sm:right-6 z-30">
          <button
            onClick={startListening}
            disabled={isListening}
            className="flex items-center gap-3 bg-green-700 hover:bg-green-800 disabled:bg-green-600 text-white px-5 sm:px-6 py-3.5 sm:py-4 rounded-full shadow-lg hover:shadow-xl transition-all"
          >
            <Mic size={21} />
            <span className="font-semibold text-sm sm:text-base">
              {isListening ? 'Listening...' : 'Talk to DukaanVoice'}
            </span>
          </button>
        </section>
      </main>
    </div>
  )
}

export default App
