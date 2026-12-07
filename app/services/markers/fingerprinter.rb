# typed: strict
# frozen_string_literal: true

module Markers
  # Chromaprint fingerprints of a file's opening and closing minutes, through
  # ffmpeg's chromaprint muxer (jellyfin-ffmpeg has it). Cached per file.
  module Fingerprinter
    extend T::Sig

    # There's nothing to fingerprint with, or to fingerprint: nothing a
    # retry could change, so DetectMarkersJob stands down quietly.
    class Unavailable < StandardError; end
    # This file has no sound to fingerprint: its own trouble, not the
    # season's.
    class NoAudio < Unavailable; end
    # ffmpeg couldn't read this file: its AnalysisRun says so.
    class ReadFailed < StandardError; end

    HEAD_SECONDS = 600
    TAIL_SECONDS = 420
    # How long a read may stand still. A whole episode off a slow share
    # outlasted the 15 min a read used to be given;
    # how long it takes is the share's business, like Media::OnePass.
    STALL_TIMEOUT = 300

    sig { returns(T::Boolean) }
    def self.available?
      @available = T.let(@available, T.nilable(T::Boolean))
      return @available unless @available.nil?

      @available = ToolRunner.run(%w[ffmpeg -hide_banner -h muxer=chromaprint], timeout: 20).stdout.include?("fp_format")
    rescue ToolRunner::Error
      @available = false
    end

    # hold: the heavy queue's (HoldHeavyWhileWatchingJob), so a read under
    # way stands still while someone watches instead of sharing the NAS
    # with their playback.
    sig { params(file: MediaFile, segment: AudioFingerprint::Segment, hold: T.nilable(ToolRunner::Hold)).returns(AudioFingerprint) }
    def self.for(file, segment, hold: nil)
      cached = AudioFingerprint.find_by(media_file: file, segment: segment.serialize)
      return cached if cached

      raise Unavailable, "this ffmpeg has no chromaprint muxer" unless available?

      duration = file.duration_seconds.to_f
      offset = segment == AudioFingerprint::Segment::Tail ? [ duration - TAIL_SECONDS, 0.0 ].max : 0.0
      length =
        case segment
        when AudioFingerprint::Segment::Tail then TAIL_SECONDS
        when AudioFingerprint::Segment::Head then HEAD_SECONDS
        when AudioFingerprint::Segment::Whole then duration.ceil + 1
        else T.absurd(segment)
        end
      audio = file.media_streams.find { |stream| stream.kind_enum == MediaStream::Kind::Audio }
      raise NoAudio, "#{file.filename}: no audio" if audio.nil?

      Tempfile.create([ "fingerprint", ".raw" ]) do |out|
        result = ToolRunner.run_advancing([ "ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-nostats", "-progress", "pipe:1", "-y",
          "-ss", format("%.3f", offset), "-t", length.to_s, "-protocol_whitelist", "file", "-i", "file:#{file.path}",
          "-map", "0:#{audio.index}", "-ac", "1", "-f", "chromaprint", "-fp_format", "raw", out.path ], stall_timeout: STALL_TIMEOUT, hold: hold)
        raise ReadFailed, "#{file.filename}: #{result.stderr.strip.lines.last}" unless result.success?

        # Unsigned 32-bit points, stored signed to fit an integer column.
        points = T.cast(File.binread(out.path).unpack("l<*"), T::Array[Integer])
        store(file, segment, offset, points)
      end
    end

    # A file's opening or closing minutes cut from its whole print, where
    # that's been (or will be) read anyway: one read of the file over the
    # share rather than three. The same points a read of just those minutes
    # gives, give or take the last one at a cut, which is a fraction of a
    # point's 0.12 s in.
    sig { params(file: MediaFile, segment: AudioFingerprint::Segment, whole: AudioFingerprint).returns(AudioFingerprint) }
    def self.from_whole(file, segment, whole)
      points = whole.points
      case segment
      when AudioFingerprint::Segment::Head
        store(file, segment, 0.0, points.first((HEAD_SECONDS / Matcher::SECONDS_PER_POINT).floor))
      when AudioFingerprint::Segment::Tail
        from = ([ file.duration_seconds.to_f - TAIL_SECONDS, 0.0 ].max / Matcher::SECONDS_PER_POINT).round.clamp(0, points.size)
        store(file, segment, from * Matcher::SECONDS_PER_POINT, points.drop(from))
      when AudioFingerprint::Segment::Whole then whole
      else T.absurd(segment)
      end
    end

    # Another season job may have read this file meanwhile: keep its print.
    sig do
      params(file: MediaFile, segment: AudioFingerprint::Segment, offset: Float, points: T::Array[Integer]).returns(AudioFingerprint)
    end
    def self.store(file, segment, offset, points)
      AudioFingerprint.create_or_find_by!(media_file: file, segment: segment.serialize) do |print|
        print.offset_seconds = offset
        print.points = points
      end
    end
    private_class_method :store
  end
end
