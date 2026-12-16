# typed: strict
# frozen_string_literal: true

module Media
  # Carries trailers, trickplay sheets and backup staging from `storage`,
  # where earlier releases kept them, to `cache` (StreamPaths): all three can
  # be made again, and fog backs `storage` up file by file every night, so
  # each one that changed was copied, uploaded and — once replaced — billed
  # offsite for weeks.
  #
  # The two are separate mounts, so a move is a copy: each item is copied
  # under a temporary name beside its new place, renamed into place (one
  # filesystem), and only then removed from the old one. A reader looking
  # for it (Trailer#path, Trickplay#directory) finds it whole at one end or
  # the other, never half-copied. An item already in its new place (a
  # trailer fetched again, sheets rendered again) wins, and the old copy is
  # removed. Runs within a time budget and picks up where it left off.
  module Relocation
    extend T::Sig

    BUDGET = T.let(45.minutes, ActiveSupport::Duration)

    # How many items moved, and whether anything is left.
    class Result < T::Struct
      const :moved, Integer
      const :done, T::Boolean
    end

    sig { params(budget: ActiveSupport::Duration).returns(Result) }
    def self.call(budget: BUDGET)
      deadline = Time.current + budget
      moved = 0
      [ [ Trailer.legacy_root, Trailer.root ], [ Trickplay.legacy_root, Trickplay.root ] ].each do |from, to|
        next unless from.directory?

        from.children.sort.each do |item|
          return Result.new(moved: moved, done: false) if Time.current > deadline

          moved += 1 if move(item, to.join(item.basename))
        end
        remove_if_empty(from)
      end
      clear_legacy_staging
      Result.new(moved: moved, done: true)
    end

    # Moves one file or folder; false when its new place already had it.
    sig { params(from: Pathname, to: Pathname).returns(T::Boolean) }
    def self.move(from, to)
      if to.exist?
        FileUtils.rm_rf(from)
        return false
      end
      to.dirname.mkpath
      temp = to.dirname.join(".moving-#{to.basename}")
      FileUtils.rm_rf(temp)
      FileUtils.cp_r(from, temp, preserve: true)
      File.rename(temp, to)
      FileUtils.rm_rf(from)
      true
    end
    private_class_method :move

    # What an earlier release staged under storage/fog: a backup fog already
    # collected, or one abandoned. Nothing reads it now. Left alone while it
    # might be a backup still being produced or downloaded (Staging's own
    # rule), then removed.
    sig { void }
    def self.clear_legacy_staging
      root = FogBackup::Staging.legacy_root
      return unless root.directory?

      root.glob("**/*").select(&:file?).each do |file|
        FileUtils.rm_f(file) if file.mtime < FogBackup::Staging::STALE_AFTER.ago
      end
      Dir.glob(root.join("**/*").to_s).sort.reverse_each do |path|
        Dir.rmdir(path) if File.directory?(path) && Dir.empty?(path)
      end
      Dir.rmdir(root) if Dir.empty?(root)
    end
    private_class_method :clear_legacy_staging

    sig { params(dir: Pathname).void }
    def self.remove_if_empty(dir)
      Dir.rmdir(dir) if dir.directory? && Dir.empty?(dir)
    end
    private_class_method :remove_if_empty
  end
end
