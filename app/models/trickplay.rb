# typed: strict
# frozen_string_literal: true

# A file's seek-bar thumbnails (PROPOSAL §5.5): one frame every
# interval_seconds, tiled into WebP sprite sheets of columns × rows.
class Trickplay < ApplicationRecord
  extend T::Sig

  belongs_to :media_file

  after_destroy_commit :remove_files

  # In `cache`: sheets can always be rendered again from the file.
  sig { returns(Pathname) }
  def self.root
    StreamPaths.cache.join("trickplay")
  end

  # Where sheets were kept before they moved to `cache`; a file's are read
  # from there until RelocateDerivedFilesJob carries them over.
  sig { returns(Pathname) }
  def self.legacy_root
    StreamPaths.storage.join("trickplay")
  end

  # The file's folder: its sheets where they are now, and where new ones are
  # rendered once they are not in the old place.
  sig { returns(Pathname) }
  def directory
    current = self.class.root.join(media_file_id.to_s)
    legacy = self.class.legacy_root.join(media_file_id.to_s)
    !current.exist? && legacy.directory? ? legacy : current
  end

  sig { params(index: Integer).returns(Pathname) }
  def sheet(index) = directory.join(version.to_s, "sheet-#{index}.webp")

  # After a restore (FogBackup::Restorer): backups leave the sprite sheets
  # out, since they can be rendered again from the file, so one whose sheets
  # didn't come back is rebuilt — and isn't offered to the player until then.
  sig { void }
  def self.requeue_missing!
    where.not(version: 0).find_each do |trickplay|
      next if trickplay.sheet(0).file?

      trickplay.update!(version: 0)
      AnalyzeMediaFileJob.perform_later(trickplay.media_file_id)
    end
  end

  private

  sig { void }
  def remove_files
    FileUtils.rm_rf([ self.class.root.join(media_file_id.to_s), self.class.legacy_root.join(media_file_id.to_s) ])
  end
end
