require('dotenv').config()
const express = require('express')
const cors = require('cors')
const { MongoClient } = require('mongodb')
const fs = require('fs')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 5000

const MONGODB_URI = process.env.MONGODB_URI
const DB_NAME = process.env.MONGODB_DB_NAME || 'dukaanvoice'

app.use(cors({
  origin: process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL.split(',').map(url => url.trim())
    : true
}))

app.use(express.json())

let client
let db
let inventoryCollection
let transactionsCollection
let connectionPromise

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const clean = ({ _id, ...document }) => document

const getInventory = async (session) => {
  const options = session ? { session } : {}
  const items = await inventoryCollection.find({}, options).toArray()
  return items.map(clean)
}

const getTransactions = async (session) => {
  const options = session ? { session } : {}

  const items = await transactionsCollection
    .find({}, options)
    .sort({ time: -1 })
    .toArray()

  return items.map(clean)
}

// Import existing db.json data only when collections are empty.
const seedDatabase = async () => {
  const seedPath = path.join(__dirname, 'data', 'db.json')

  if (!fs.existsSync(seedPath)) {
    console.log('No db.json seed file found. Starting with empty collections.')
    return
  }

  const existingData = JSON.parse(fs.readFileSync(seedPath, 'utf8'))

  const inventoryCount = await inventoryCollection.countDocuments()
  const transactionCount = await transactionsCollection.countDocuments()

  if (inventoryCount === 0 && existingData.inventory?.length) {
    await inventoryCollection.insertMany(existingData.inventory)
    console.log('Initial inventory imported from db.json')
  }

  if (transactionCount === 0 && existingData.transactions?.length) {
    await transactionsCollection.insertMany(existingData.transactions)
    console.log('Initial transactions imported from db.json')
  }
}

// Reusable MongoDB connection for local and Vercel environments
const connectDatabase = async () => {
  if (!connectionPromise) {
    connectionPromise = (async () => {
      if (!MONGODB_URI) {
        throw new Error('MONGODB_URI environment variable is missing')
      }

      client = new MongoClient(MONGODB_URI, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000
      })

      await client.connect()

      db = client.db(DB_NAME)

      inventoryCollection = db.collection('inventory')
      transactionsCollection = db.collection('transactions')

      console.log('Connected to MongoDB successfully!')
    })().catch(async (error) => {
      if (client) {
        await client.close().catch(() => {})
      }

      connectionPromise = null
      throw error
    })
  }

  return connectionPromise
}

// Ensure MongoDB is connected before processing requests
app.use(async (req, res, next) => {
  try {
    await connectDatabase()
    next()
  } catch (error) {
    next(error)
  }
})

// Health check
app.get('/', (req, res) => {
  res.json({
    message: 'DukaanVoice backend is running!',
    database: 'MongoDB'
  })
})

// Get all dashboard data
app.get('/api/data', async (req, res, next) => {
  try {
    const [inventory, transactions] = await Promise.all([
      getInventory(),
      getTransactions()
    ])

    res.json({ inventory, transactions })
  } catch (error) {
    next(error)
  }
})

// Get inventory
app.get('/api/inventory', async (req, res, next) => {
  try {
    res.json(await getInventory())
  } catch (error) {
    next(error)
  }
})

// Add inventory item
app.post('/api/inventory', async (req, res, next) => {
  try {
    const { name, stock, unit, threshold } = req.body

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof unit !== 'string' ||
      !unit.trim() ||
      !Number.isFinite(stock) ||
      stock < 0 ||
      !Number.isFinite(threshold) ||
      threshold < 0
    ) {
      throw new HttpError(400, 'Please provide valid product details')
    }

    const existingItem = await inventoryCollection.findOne({
      name: {
        $regex: `^${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        $options: 'i'
      }
    })

    if (existingItem) {
      throw new HttpError(400, 'Product already exists')
    }

    const newItem = {
      name: name.trim(),
      stock,
      unit: unit.trim(),
      threshold
    }

    await inventoryCollection.insertOne(newItem)

    res.status(201).json({
      message: 'Product added successfully',
      inventory: await getInventory()
    })
  } catch (error) {
    next(error)
  }
})

// Update stock
app.put('/api/inventory/:name', async (req, res, next) => {
  try {
    const { stock } = req.body

    if (!Number.isFinite(stock) || stock < 0) {
      throw new HttpError(400, 'Invalid stock quantity')
    }

    const item = await inventoryCollection.findOne({
      name: req.params.name
    })

    if (!item) {
      throw new HttpError(404, 'Product not found')
    }

    await inventoryCollection.updateOne(
      { _id: item._id },
      { $set: { stock } }
    )

    res.json({
      message: 'Stock updated successfully',
      inventory: await getInventory()
    })
  } catch (error) {
    next(error)
  }
})

// Get transactions
app.get('/api/transactions', async (req, res, next) => {
  try {
    res.json(await getTransactions())
  } catch (error) {
    next(error)
  }
})

// Add transaction
app.post('/api/transactions', async (req, res, next) => {
  const { name, amount, type, product, quantity } = req.body

  if (typeof name !== 'string' || !name.trim() || !amount || !type) {
    return res.status(400).json({
      message: 'Missing required transaction details'
    })
  }

  if (!['Sale', 'Purchase', 'Expense'].includes(type)) {
    return res.status(400).json({
      message: 'Invalid transaction type'
    })
  }

  const parsedAmount = Number(amount)
  const parsedQuantity = Number(quantity)

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({
      message: 'Invalid transaction amount'
    })
  }

  const newTransaction = {
    name: name.trim(),
    time: new Date().toISOString(),
    amount: parsedAmount,
    type
  }

  const session = client.startSession()

  try {
    let inventoryAfter = []

    await session.withTransaction(async () => {
      if (type !== 'Expense') {
        if (
          typeof product !== 'string' ||
          !Number.isFinite(parsedQuantity) ||
          parsedQuantity <= 0
        ) {
          throw new HttpError(400, 'Invalid product or quantity')
        }

        const matchedItem = await inventoryCollection.findOne(
          { name: product },
          { session }
        )

        if (!matchedItem) {
          throw new HttpError(400, 'Invalid product or quantity')
        }

        if (type === 'Sale' && matchedItem.stock < parsedQuantity) {
          throw new HttpError(
            400,
            `Insufficient stock! Only ${matchedItem.stock} ${matchedItem.unit} available.`
          )
        }

        const stockChange = type === 'Sale'
          ? -parsedQuantity
          : parsedQuantity

        await inventoryCollection.updateOne(
          { _id: matchedItem._id },
          { $inc: { stock: stockChange } },
          { session }
        )
      }

      await transactionsCollection.insertOne(
        newTransaction,
        { session }
      )

      inventoryAfter = await getInventory(session)
    })

    res.status(201).json({
      message: 'Transaction saved successfully',
      transaction: newTransaction,
      inventory: inventoryAfter
    })
  } catch (error) {
    next(error)
  } finally {
    await session.endSession()
  }
})

// Centralized error handling
app.use((err, req, res, next) => {
  console.error('API Error:', err.message)

  res.status(err.status || 500).json({
    message: err.status ? err.message : 'Internal server error'
  })
})

// Start server for local development and Docker
const startServer = async () => {
  try {
    await connectDatabase()
    await seedDatabase()

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`DukaanVoice server running on port ${PORT}`)
    })
  } catch (error) {
    console.error('Server startup failed:', error.message)
    process.exit(1)
  }
}

// Traditional server startup only outside Vercel
if (require.main === module && !process.env.VERCEL) {
  startServer()
}

// Export Express application for Vercel
module.exports = app