require('./server').listen(0, '127.0.0.1', function ready() {
  process.send({ port: this.address().port })
})
