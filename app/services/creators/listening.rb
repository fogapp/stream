# typed: strict
# frozen_string_literal: true

module Creators
  # A file heard as short pieces from all through it (PROPOSAL §5.6), each
  # with whose voice it is. One whole recording's print would be a blur of
  # everyone on it.
  class Listening
    extend T::Sig

    class Error < StandardError; end

    SECONDS = 4
    RATE = 16_000
    PIECE_BYTES = T.let(SECONDS * RATE * 2, Integer)
    # Quieter than this, of 32768, nobody's talking.
    SILENCE = 160.0
    STALL_TIMEOUT = 300

    sig { params(voices: Think::Voices, hold: T.nilable(ToolRunner::Hold)).void }
    def initialize(voices: Think::Voices.new, hold: nil)
      @voices = voices
      @hold = hold
    end

    sig { params(path: String, duration: Float, most: Integer).returns(T::Array[Think::Voices::Print]) }
    def call(path, duration, most:)
      pieces(path, duration, most).filter_map { |samples| print(samples) }
    end

    private

    # Sixteen-bit mono, one piece after another.
    sig { params(path: String, duration: Float, most: Integer).returns(T::Array[String]) }
    def pieces(path, duration, most)
      every = [ duration / most, SECONDS.to_f ].max
      Tempfile.create([ "listening", ".raw" ]) do |out|
        result = ToolRunner.run_advancing([ "ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-nostats", "-progress", "pipe:1", "-y",
          "-protocol_whitelist", "file", "-i", "file:#{path}", "-map", "0:a:0",
          # In hundredths of a second, so the pieces come out whole.
          "-af", "aresample=#{RATE},asetnsamples=n=#{RATE / 100},aselect='lt(mod(t,#{format("%.2f", every)}),#{SECONDS})'",
          "-ac", "1", "-f", "s16le", out.path ], stall_timeout: STALL_TIMEOUT, hold: @hold)
        raise Error, "couldn't be listened to: #{result.stderr.strip.lines.last}" unless result.success?

        sound = File.binread(out.path)
        (0...(sound.bytesize / PIECE_BYTES)).filter_map { |at| sound.byteslice(at * PIECE_BYTES, PIECE_BYTES) }.first(most)
      end
    end

    sig { params(samples: String).returns(T.nilable(Think::Voices::Print)) }
    def print(samples)
      levels = T.cast(samples.unpack("s<*"), T::Array[Integer])
      return nil if Math.sqrt(levels.sum { |level| level * level }.to_f / levels.size) < SILENCE

      Tempfile.create([ "piece", ".wav" ], binmode: true) do |wav|
        wav.write([ "RIFF", 36 + samples.bytesize, "WAVEfmt ", 16, 1, 1, RATE, RATE * 2, 2, 16, "data", samples.bytesize ].pack("a4Va8VvvVVvva4V"), samples)
        wav.flush
        @voices.print(Pathname.new(wav.path))
      end
    end
  end
end
