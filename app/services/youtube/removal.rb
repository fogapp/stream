# typed: strict
# frozen_string_literal: true

module Youtube
  # Deletes a file Stream fetched itself, and says so on its row: never one
  # outside the download folder, and never one it has no row for.
  module Removal
    extend T::Sig

    sig { params(row: YoutubeDownload).returns(T::Boolean) }
    def self.call(row)
      path = row.path
      root = row.channel&.library&.download_root
      return false if path.nil? || root.nil? || !Media::SafePath.within?(path, root)

      DownloadFiles.delete(path)
      row.update!(state: YoutubeDownload::State::Removed.serialize, finished_at: Time.current)
      # Known gone, not guessed at: a scan that finds a folder empty takes it
      # for a share that isn't mounted, and leaves what was in it alone.
      MediaFile.unscoped.where(household_id: row.household_id, path: path)
        .update_all(state: MediaFile::State::Missing.serialize, missing_since: Time.current, updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
      true
    end

    # So the library notices they've gone, a folder at a time.
    sig { params(rows: T::Array[YoutubeDownload]).void }
    def self.rescan(rows)
      rows.filter_map(&:channel).uniq.each do |channel|
        root = channel.library&.download_root
        ScanLibraryJob.perform_later(channel.library_id, File.join(root, channel.folder)) if root
      end
    end
  end
end
