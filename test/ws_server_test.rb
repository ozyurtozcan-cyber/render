# frozen_string_literal: true

require 'minitest/autorun'
require 'net/http'
require 'open3'
$LOAD_PATH.unshift File.expand_path('../sketchup/lens_render', __dir__)
require 'ws_server'

class WsServerTest < Minitest::Test
  VIEWER = File.expand_path('../sketchup/lens_render/viewer', __dir__)

  def setup
    @server = LensRender::WsServer.new(static_root: VIEWER, port: 0)
    @server.start
    @server.on_open { |c| @server.send_text(c, 'hoş geldin') }
    @server.on_message { |c, text| @server.send_text(c, text) }
    @closed = 0
    @server.on_close { |_c| @closed += 1 }
    @stop = false
    @thread = Thread.new { @server.poll until @stop }
  end

  def teardown
    @stop = true
    @thread.join
    @server.stop
  end

  def test_accept_key_matches_rfc_example
    assert_equal 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=', LensRender::WsServer.accept_key('dGhlIHNhbXBsZSBub25jZQ==')
  end

  def test_serves_viewer
    res = Net::HTTP.get_response(URI("http://127.0.0.1:#{@server.port}/"))
    assert_equal '200', res.code
    assert_includes res.body.force_encoding('UTF-8'), 'Lens'
    js = Net::HTTP.get_response(URI("http://127.0.0.1:#{@server.port}/vendor/three.module.min.js"))
    assert_equal '200', js.code
    assert_match(/javascript/, js['content-type'])
  end

  def test_blocks_path_traversal
    res = Net::HTTP.get_response(URI("http://127.0.0.1:#{@server.port}/../ws_server.rb"))
    assert_equal '404', res.code
    res = Net::HTTP.get_response(URI("http://127.0.0.1:#{@server.port}/%2e%2e/ws_server.rb"))
    assert_equal '404', res.code
  end

  def test_websocket_echo_small_and_large_utf8
    out, status = Open3.capture2e('node', File.join(__dir__, 'ws_client.mjs'), "ws://127.0.0.1:#{@server.port}/ws")
    assert status.success?, out
    assert_equal 'OK', out.strip
    sleep 0.2
    assert_equal 1, @closed
  end
end
