# frozen_string_literal: true
#
# Lens - yerel HTTP + WebSocket sunucusu.
#
# SketchUp'ın Ruby'si tek iş parçacığında çalışır ve Ruby Thread'leri
# SketchUp boştayken düzgün zamanlanmaz. Bu yüzden sunucu hiç bloklamaz:
# her şey `poll` çağrısında, engellemeyen (nonblock) soket işlemleriyle
# yapılır. `poll` SketchUp tarafında UI.start_timer ile düzenli çağrılır.
#
# Yalnızca 127.0.0.1'e bağlanır; dışarıdan erişilemez.
#
# Desteklenenler (RFC 6455): el sıkışma, metin/ikili çerçeve, parçalı mesaj,
# ping/pong, kapanış. Ayrıca görüntüleyici dosyaları için basit statik HTTP.

require 'socket'
require 'digest/sha1'

module LensRender
  class WsServer
    GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
    MAX_HEADER = 16 * 1024
    MAX_MESSAGE = 16 * 1024 * 1024

    MIME = {
      '.html' => 'text/html; charset=utf-8',
      '.js'   => 'text/javascript; charset=utf-8',
      '.css'  => 'text/css; charset=utf-8',
      '.json' => 'application/json; charset=utf-8',
      '.png'  => 'image/png',
      '.jpg'  => 'image/jpeg',
      '.svg'  => 'image/svg+xml',
      '.txt'  => 'text/plain; charset=utf-8'
    }.freeze

    # Bağlı tek bir istemci (tarayıcı sekmesi ya da HTTP isteği).
    class Client
      attr_reader :socket, :id
      attr_accessor :state, :inbuf, :fragments, :fragment_opcode, :close_after_flush, :data

      def initialize(socket, id)
        @socket = socket
        @id = id
        @state = :http
        @inbuf = String.new(encoding: Encoding::BINARY)
        @out = [] # gönderilmeyi bekleyen parçalar
        @out_offset = 0
        @out_bytes = 0
        @fragments = nil
        @fragment_opcode = nil
        @close_after_flush = false
        @closed = false
        @data = {} # Sync katmanının istemciye özel verisi
      end

      def websocket?
        @state == :ws
      end

      def closed?
        @closed
      end

      def pending_bytes
        @out_bytes
      end

      def enqueue(bytes)
        return if @closed || bytes.empty?
        @out << bytes
        @out_bytes += bytes.bytesize
      end

      # Kuyruğu olabildiğince gönderir. Soket dolunca bırakır.
      def flush(deadline)
        until @out.empty?
          chunk = @out.first
          piece = @out_offset.zero? ? chunk : chunk.byteslice(@out_offset, chunk.bytesize - @out_offset)
          n = @socket.write_nonblock(piece, exception: false)
          return if n == :wait_writable || n.nil?
          @out_bytes -= n
          if n >= piece.bytesize
            @out.shift
            @out_offset = 0
          else
            @out_offset += n
            return
          end
          return if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        end
        close if @close_after_flush
      end

      def close
        return if @closed
        @closed = true
        begin
          @socket.close
        rescue StandardError
          nil
        end
      end
    end

    attr_reader :port, :host

    # static_root: görüntüleyici dosyalarının klasörü.
    def initialize(static_root:, host: '127.0.0.1', port: 8765, port_range: 10, logger: nil)
      @static_root = File.expand_path(static_root)
      @host = host
      @base_port = port
      @port_range = port_range
      @logger = logger
      @clients = []
      @next_id = 1
      @server = nil
      @on_open = nil
      @on_message = nil
      @on_close = nil
    end

    def on_open(&blk)
      @on_open = blk
    end

    def on_message(&blk)
      @on_message = blk
    end

    def on_close(&blk)
      @on_close = blk
    end

    def running?
      !@server.nil?
    end

    # İlk boş portu bulup dinlemeye başlar. Portu döndürür.
    def start
      return @port if running?
      last_error = nil
      @port_range.times do |i|
        candidate = @base_port.zero? ? 0 : @base_port + i
        begin
          @server = TCPServer.new(@host, candidate)
          @port = @server.addr[1]
          log("sunucu http://#{@host}:#{@port}/ adresinde açıldı")
          return @port
        rescue Errno::EADDRINUSE, Errno::EACCES => e
          last_error = e
        end
      end
      raise last_error || 'port bulunamadı'
    end

    def stop
      @clients.each(&:close)
      @clients.clear
      @server&.close
      @server = nil
      log('sunucu kapatıldı')
    end

    def websocket_clients
      @clients.select { |c| c.websocket? && !c.closed? }
    end

    # Ana döngü adımı. budget_s: bu çağrıda gönderme için ayrılan süre.
    def poll(budget_s = 0.010)
      return unless running?
      accept_new
      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + budget_s
      @clients.each do |c|
        next if c.closed?
        read_from(c)
        c.flush(deadline) unless c.closed?
      rescue IOError, SystemCallError => e
        log("istemci #{c.id} hatası: #{e.class}")
        drop(c)
      end
      @clients.reject!(&:closed?)
    end

    # Ek klasör bağlama: ör. '/kutuphane/' => Lens kütüphanesi (HDRI vb.). Yalnız o klasörün içi sunulur.
    def mount(prefix, dir)
      @mounts ||= {}
      @mounts[prefix] = File.expand_path(dir)
    end

    def send_text(client, str)
      client.enqueue(self.class.frame(str.to_s.dup.force_encoding(Encoding::BINARY), 0x1))
    end

    def send_binary(client, bytes)
      client.enqueue(self.class.frame(bytes.b, 0x2))
    end

    def broadcast(str)
      frame = self.class.frame(str.to_s.dup.force_encoding(Encoding::BINARY), 0x1)
      websocket_clients.each { |c| c.enqueue(frame) }
    end

    # --- WebSocket çerçeve kodlama (sunucu -> istemci, maskesiz) ---
    def self.frame(payload, opcode)
      len = payload.bytesize
      header =
        if len < 126
          [0x80 | opcode, len].pack('CC')
        elsif len < 65_536
          [0x80 | opcode, 126, len].pack('CCn')
        else
          [0x80 | opcode, 127, len >> 32, len & 0xFFFFFFFF].pack('CCNN')
        end
      header + payload
    end

    def self.accept_key(key)
      [Digest::SHA1.digest(key + GUID)].pack('m0')
    end

    private

    def log(msg)
      @logger&.call("[Lens] #{msg}")
    end

    def accept_new
      loop do
        sock = @server.accept_nonblock(exception: false)
        break if sock == :wait_readable || sock.nil?
        begin
          sock.setsockopt(Socket::IPPROTO_TCP, Socket::TCP_NODELAY, 1)
        rescue StandardError
          nil
        end
        @clients << Client.new(sock, @next_id)
        @next_id += 1
      end
    end

    def read_from(client)
      loop do
        data = client.socket.read_nonblock(65_536, exception: false)
        break if data == :wait_readable
        if data.nil? # karşı taraf kapattı
          drop(client)
          return
        end
        client.inbuf << data
      end
      if client.state == :http
        handle_http(client)
      else
        handle_frames(client)
      end
    end

    def drop(client)
      was_ws = client.websocket?
      client.close
      @on_close&.call(client) if was_ws
    end

    # --- HTTP ---

    def handle_http(client)
      idx = client.inbuf.index("\r\n\r\n")
      if idx.nil?
        drop(client) if client.inbuf.bytesize > MAX_HEADER
        return
      end
      head = client.inbuf.byteslice(0, idx)
      client.inbuf = client.inbuf.byteslice(idx + 4, client.inbuf.bytesize - idx - 4) || String.new(encoding: Encoding::BINARY)
      lines = head.split("\r\n")
      method, path, = lines.shift.to_s.split(' ')
      headers = {}
      lines.each do |l|
        k, v = l.split(':', 2)
        headers[k.strip.downcase] = v.to_s.strip if k
      end

      # Güvenlik: başka bir web sitesinin tarayıcı üzerinden bu sunucuya
      # erişmesini (DNS rebinding, siteler arası WebSocket) engelle.
      unless allowed_host?(headers['host'])
        respond(client, 403, 'text/plain; charset=utf-8', 'Yasak')
        return
      end

      if headers['upgrade'].to_s.downcase == 'websocket' && headers['sec-websocket-key']
        unless allowed_origin?(headers['origin'])
          log("izinsiz kaynaktan bağlantı reddedildi: #{headers['origin']}")
          respond(client, 403, 'text/plain; charset=utf-8', 'Yasak')
          return
        end
        handshake(client, headers['sec-websocket-key'])
      elsif method == 'GET' || method == 'HEAD'
        serve_static(client, path.to_s, method == 'HEAD')
      else
        respond(client, 405, 'text/plain; charset=utf-8', 'Yöntem desteklenmiyor')
      end
    end

    LOCAL_NAMES = %w[127.0.0.1 localhost].freeze

    # Host başlığı yalnızca 127.0.0.1:port ya da localhost:port olabilir.
    def allowed_host?(host)
      return false if host.nil?
      LOCAL_NAMES.any? { |n| host == "#{n}:#{@port}" || host == n }
    end

    # Origin yoksa (tarayıcı dışı istemci, ör. ileride UE5) izin verilir.
    # Varsa yalnızca görüntüleyicinin kendi adresi kabul edilir.
    def allowed_origin?(origin)
      return true if origin.nil? || origin.empty?
      LOCAL_NAMES.any? { |n| origin == "http://#{n}:#{@port}" }
    end

    def handshake(client, key)
      resp = "HTTP/1.1 101 Switching Protocols\r\n" \
             "Upgrade: websocket\r\n" \
             "Connection: Upgrade\r\n" \
             "Sec-WebSocket-Accept: #{self.class.accept_key(key)}\r\n\r\n"
      client.enqueue(resp.b)
      client.state = :ws
      log("görüntüleyici bağlandı (##{client.id})")
      @on_open&.call(client)
      handle_frames(client) unless client.inbuf.empty?
    end

    def serve_static(client, raw_path, head_only)
      path = raw_path.split('?', 2).first.to_s
      path = '/index.html' if path == '/' || path.empty?
      root = @static_root
      (@mounts || {}).each do |prefix, dir|
        next unless path.start_with?(prefix)
        root = dir
        path = path[prefix.length..]
        break
      end
      rel = percent_decode(path.sub(%r{\A/+}, ''))
      full = File.expand_path(rel, root)
      inside = full.start_with?(root + File::SEPARATOR) || full.start_with?(root + '/')
      unless inside && File.file?(full)
        respond(client, 404, 'text/plain; charset=utf-8', 'Bulunamadı')
        return
      end
      body = File.binread(full)
      type = MIME[File.extname(full).downcase] || 'application/octet-stream'
      respond(client, 200, type, body, head_only)
    end

    # %20 gibi kodları çözer (Türkçe ve boşluklu dosya adları).
    # Bozuk kod ya da boş karakter (\0) gelirse dosya yolu hatası sunucu adımını düşürmesin (0.4.98).
    def percent_decode(str)
      str.gsub(/%([0-9A-Fa-f]{2})/) { Regexp.last_match(1).hex.chr }.force_encoding(Encoding::UTF_8).scrub('').delete("\0")
    end

    def respond(client, code, type, body, head_only = false)
      reason = { 200 => 'OK', 403 => 'Forbidden', 404 => 'Not Found', 405 => 'Method Not Allowed' }[code] || 'OK'
      body = body.b
      head = "HTTP/1.1 #{code} #{reason}\r\n" \
             "Content-Type: #{type}\r\n" \
             "Content-Length: #{body.bytesize}\r\n" \
             "Cache-Control: no-store\r\n" \
             "Connection: close\r\n\r\n"
      client.enqueue(head.b)
      client.enqueue(body) unless head_only
      client.close_after_flush = true
    end

    # --- WebSocket çerçeve çözme (istemci -> sunucu, maskeli) ---

    def handle_frames(client)
      buf = client.inbuf
      loop do
        break if buf.bytesize < 2
        b0, b1 = buf.unpack('CC')
        fin = (b0 & 0x80) != 0
        opcode = b0 & 0x0F
        masked = (b1 & 0x80) != 0
        len = b1 & 0x7F
        pos = 2
        if len == 126
          break if buf.bytesize < 4
          len = buf.byteslice(2, 2).unpack1('n')
          pos = 4
        elsif len == 127
          break if buf.bytesize < 10
          hi, lo = buf.byteslice(2, 8).unpack('NN')
          len = (hi << 32) | lo
          pos = 10
        end
        if len > MAX_MESSAGE
          drop(client)
          return
        end
        mask = nil
        if masked
          break if buf.bytesize < pos + 4
          mask = buf.byteslice(pos, 4).bytes
          pos += 4
        end
        break if buf.bytesize < pos + len
        payload = buf.byteslice(pos, len)
        buf = buf.byteslice(pos + len, buf.bytesize - pos - len) || String.new(encoding: Encoding::BINARY)
        payload = unmask(payload, mask) if mask
        handle_frame(client, fin, opcode, payload)
        return if client.closed?
      end
      client.inbuf = buf
    end

    def unmask(payload, mask)
      bytes = payload.bytes
      bytes.each_index { |i| bytes[i] ^= mask[i & 3] }
      bytes.pack('C*')
    end

    def handle_frame(client, fin, opcode, payload)
      case opcode
      when 0x0 # devam parçası
        return if client.fragments.nil?
        client.fragments << payload
        if fin
          deliver(client, client.fragment_opcode, client.fragments)
          client.fragments = nil
        end
      when 0x1, 0x2
        if fin
          deliver(client, opcode, payload)
        else
          client.fragments = payload.dup
          client.fragment_opcode = opcode
        end
      when 0x8 # kapanış
        client.enqueue(self.class.frame(payload.byteslice(0, 2) || ''.b, 0x8))
        client.close_after_flush = true
        was_ws = client.websocket?
        client.state = :closing
        @on_close&.call(client) if was_ws
      when 0x9 # ping
        client.enqueue(self.class.frame(payload, 0xA))
      end
    end

    def deliver(client, opcode, payload)
      text = opcode == 0x1 ? payload.force_encoding(Encoding::UTF_8) : payload
      @on_message&.call(client, text)
    end
  end
end
