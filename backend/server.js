
const express = require('express')
const cors = require('cors')
const fs = require('fs')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 5000

const DB_PATH = path.join(__dirname, 'data', 'db.json')

app.use(cors())
app.use(express.json())

const readDatabase = () => {
  const data = fs.readFileSync(DB_PATH, 'utf8')
  return JSON.parse(data)
}

const writeDatabase = (data) => {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2))
}

app.get('/', (req, res) => {
  res.json({
    message: 'DukaanVoice backend is running!'
  })
})

app.get('/api/data', (req, res) => {
  const data = readDatabase()
  res.json(data)
})

app.get('/api/inventory', (req, res) => {
  const data = readDatabase()
  res.json(data.inventory)
})

app.post('/api/inventory', (req, res) => {
  const { name, stock, unit, threshold } = req.body

  if (
    !name ||
    !unit ||
    !Number.isFinite(stock) ||
    stock < 0 ||
    !Number.isFinite(threshold) ||
    threshold < 0
  ) {
    return res.status(400).json({
      message: 'Please provide valid product details'
    })
  }

  const data = readDatabase()

  const existingItem = data.inventory.find(
    item => item.name.toLowerCase() === name.trim().toLowerCase()
  )

  if (existingItem) {
    return res.status(400).json({
      message: 'Product already exists'
    })
  }

  const newItem = {
    name: name.trim(),
    stock,
    unit: unit.trim(),
    threshold
  }

  data.inventory.push(newItem)
  writeDatabase(data)

  res.status(201).json({
    message: 'Product added successfully',
    inventory: data.inventory
  })
})

app.put('/api/inventory/:name', (req, res) => {
  const { stock } = req.body

  if (!Number.isFinite(stock) || stock < 0) {
    return res.status(400).json({
      message: 'Invalid stock quantity'
    })
  }

  const data = readDatabase()

  const item = data.inventory.find(
    product => product.name === req.params.name
  )

  if (!item) {
    return res.status(404).json({
      message: 'Product not found'
    })
  }

  item.stock = stock

  writeDatabase(data)

  res.json({
    message: 'Stock updated successfully',
    inventory: data.inventory
  })
})

app.get('/api/transactions', (req, res) => {
  const data = readDatabase()
  res.json(data.transactions)
})

app.post('/api/transactions', (req, res) => {
  console.log('Received request:', req.body)

  const { name, amount, type, product, quantity } = req.body

  if (!name || !amount || !type) {
    return res.status(400).json({
      message: 'Missing required transaction details'
    })
  }

  if (!['Sale', 'Purchase', 'Expense'].includes(type)) {
    return res.status(400).json({
      message: 'Invalid transaction type'
    })
  }

  const data = readDatabase()

  const matchedItem = data.inventory.find(
    item => item.name === product
  )

  const parsedAmount = Number(amount)
  const parsedQuantity = Number(quantity)

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({
      message: 'Invalid transaction amount'
    })
  }

  if (type !== 'Expense') {
    if (
      !matchedItem ||
      !Number.isFinite(parsedQuantity) ||
      parsedQuantity <= 0
    ) {
      return res.status(400).json({
        message: 'Invalid product or quantity'
      })
    }

    if (type === 'Sale' && matchedItem.stock < parsedQuantity) {
      return res.status(400).json({
        message: `Insufficient stock! Only ${matchedItem.stock} ${matchedItem.unit} available.`
      })
    }

    matchedItem.stock += type === 'Sale'
      ? -parsedQuantity
      : parsedQuantity
  }

  const newTransaction = {
  name,
  time: new Date().toISOString(),
  amount: parsedAmount,
  type
}

  data.transactions.unshift(newTransaction)
  writeDatabase(data)

  res.status(201).json({
    message: 'Transaction saved successfully',
    transaction: newTransaction,
    inventory: data.inventory
  })
})

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://localhost:${PORT}`)
})
