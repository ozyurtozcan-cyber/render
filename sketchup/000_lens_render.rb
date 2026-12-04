# frozen_string_literal: true
#
# Lens - SketchUp için canlı, Türkçe render eklentisi (teknik deneme).
# Bu dosya SketchUp'ın Plugins klasörüne kopyalanır ve eklentiyi kaydeder.
#
# Dosya adı "000_" ile başlar: SketchUp Plugins klasöründeki dosyaları ada göre
# sırayla yükler ve Uzantılar menüsüne o sırayla ekler. Böylece Lens menüde
# üstte, 000_ ile başlayan diğer eklentilerin arasında durur.

require 'sketchup'
require 'extensions'

module LensRender
  VERSION = '0.4.100'
  PLUGIN_DIR = File.join(File.dirname(__FILE__), 'lens_render')

  unless file_loaded?(__FILE__)
    ext = SketchupExtension.new('Lens Canlı Render', File.join(PLUGIN_DIR, 'main'))
    ext.description = 'SketchUp modelini ayrı bir render penceresine canlı ve ' \
                      'eşzamanlı aktarır. Teknik deneme sürümü.'
    ext.version = VERSION
    ext.creator = 'Özcan'
    ext.copyright = '2026'
    Sketchup.register_extension(ext, true)
    file_loaded(__FILE__)
  end
end
