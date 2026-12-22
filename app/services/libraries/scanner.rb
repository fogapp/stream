# typed: strict
# frozen_string_literal: true

module Libraries
  # Walks a library's roots and brings media_files in line with the disk
  # (PROPOSAL §5.1): new and changed files are queued for probing, vanished
  # ones marked missing, and missing ones past their grace deleted.
  #
  # The lesson this is built around: a NAS share that has dropped off looks
  # exactly like an empty folder. A scan that trusted it would mark the whole
  # library missing and, a month later, delete everyone's watch history. So a
  # root that can't be read, or that reads as empty while Stream knows files
  # under it, fails the scan instead — and a failed scan changes nothing
  # (hook's "checkpoints advance only on full success"). A folder inside a
  # root that can't be read is the same lesson, smaller (Libraries::Walker):
  # what's under it stays as it is, and the scan says so.
  class Scanner
    extend T::Sig

    class RootUnavailable < StandardError; end

    # A known file as the walk reads it: id, path, size, mtime, state and
    # its remembered sidecar subtitles.
    Row = T.type_alias { [ String, String, Integer, ActiveSupport::TimeWithZone, String, T.untyped ] }
    # A video as the walk found it: size and mtime.
    Seen = T.type_alias { [ Integer, Time ] }

    # Folders are compared with what Stream knows a batch at a time, each
    # folder whole once the walk has finished with it, so a scan holds a
    # batch and the folders still open rather than the whole library. All of
    # it at once was ~7 million objects for each hourly scan (Glass,
    # 2026-12-19).
    BATCH = 500
    # A row's folder, to fetch only the rows of a batch's folders.
    FOLDER_OF_PATH = "left(media_files.path, length(media_files.path) - strpos(reverse(media_files.path), '/'))"

    class Counts < T::Struct
      extend T::Sig

      prop :seen, Integer, default: 0
      prop :added, Integer, default: 0
      prop :changed, Integer, default: 0
      prop :missing, Integer, default: 0
      prop :purged, Integer, default: 0
      # What couldn't be read, and so wasn't judged.
      prop :unread, T::Array[String], factory: -> { [] }

      sig { returns(T::Hash[String, Integer]) }
      def to_h = { "seen" => seen, "added" => added, "changed" => changed, "missing" => missing, "purged" => purged, "unread" => unread.size }
    end

    # Synology and macOS litter shares with these; none of them hold video
    # anyone means to watch.
    SKIPPED_DIRECTORIES = T.let(%w[@eaDir #recycle #snapshot .AppleDouble lost+found].to_set.freeze, T::Set[String])
    SAMPLE = /(\A|[\s._-])sample([\s._-]|\z)/i
    # What the arr stack and Plex put beside a video: never a video, a
    # subtitle or a folder, so not worth a round trip to the share each.
    # A list of what to pass over, not of what to keep: a folder can be
    # called anything ("Show.Name.2019"), so an unknown extension is looked at.
    IGNORED_EXTENSIONS = T.let(%w[
      .nfo .jpg .jpeg .png .gif .webp .tbn .bif .txt .xml .json .db .ini .log .url .lnk .exe
      .sfv .md5 .par2 .nzb .torrent .rar .zip .7z .partial .part .!qb
    ].to_set.freeze, T::Set[String])

    sig { params(library: Library, subpath: T.nilable(String)).void }
    def initialize(library, subpath: nil)
      @library = library
      @subpath = subpath
      @counts = T.let(Counts.new, Counts)
      @to_probe = T.let([], T::Array[String])
      # The batch's new files, whose sidecars went in with them.
      @created = T.let(Set.new, T::Set[String])
      # Subtitle files seen in each folder, for the videos beside them.
      @subtitles = T.let({}, T::Hash[String, T::Array[String]])
    end

    sig { returns(Counts) }
    def call
      scope_roots.each { |root| reconcile(root) }
      purge_expired
      ActiveJob.perform_all_later(@to_probe.map { |id| ProbeMediaFileJob.new(id) }) if @to_probe.any?
      @counts
    end

    private

    # A targeted scan walks just the given path, which must sit inside one of
    # the library's roots; a full scan walks every root.
    sig { returns(T::Array[String]) }
    def scope_roots
      subpath = @subpath
      return @library.roots if subpath.nil?

      raise RootUnavailable, "#{subpath} is not inside this library's folders" unless @library.root_for(subpath)

      [ subpath ]
    end

    # Nothing is marked missing until the whole root has been walked: a
    # share dropping off part way reads as folders emptying, and only the
    # end of the walk can tell that from files really gone.
    sig { params(root: String).void }
    def reconcile(root)
      known = MediaFile.unscoped.where(library_id: @library.id).where("path = :root OR path LIKE :prefix",
        root: root, prefix: "#{ActiveRecord::Base.sanitize_sql_like(root.chomp('/'))}/%")
      seen_before = @counts.seen
      gone = T.let([], T::Array[Row])
      walked = T.let(Set.new, T::Set[String])
      batch = T.let({}, T::Hash[String, Seen])
      folders = T.let([], T::Array[String])
      open = T.let({}, T::Hash[String, T::Hash[String, Seen]])

      finished = lambda do |dir|
        # The folder as File.dirname writes it (a root may end in a slash).
        folder = File.dirname(File.join(dir, "-"))
        walked << folder
        folders << folder
        batch.merge!(open.delete(folder) || {})
        compare(known, batch, folders, gone) if batch.size >= BATCH || folders.size >= BATCH
      end
      walk(root, finished) { |path, seen| (open[File.dirname(path)] ||= {})[path] = seen }
      compare(known, batch, folders, gone) if folders.any?

      present_known = known.where.not(state: MediaFile::State::Missing.serialize)
      if @counts.seen == seen_before && present_known.exists? && File.directory?(root)
        raise RootUnavailable, "#{root} reads as empty but Stream knows #{present_known.count} files there. " \
                               "Is the share mounted?"
      end

      missing = gone.reject { |row| row[4] == MediaFile::State::Missing.serialize }.map { |row| [ row[0], row[1] ] }
      missing.concat(unwalked(present_known, walked))
      mark_missing(missing.reject { |_id, path| unread?(path) }.map(&:first))
    end

    # One batch: each video found against its row, and the rows of those
    # folders that weren't found kept in `gone` for the end of the walk.
    sig do
      params(known: ActiveRecord::Relation, batch: T::Hash[String, Seen], folders: T::Array[String], gone: T::Array[Row]).void
    end
    def compare(known, batch, folders, gone)
      rows = T.let(known.where("#{FOLDER_OF_PATH} IN (?)", folders)
        .pluck(:id, :path, :size, :mtime, :state, :sidecar_subtitles).index_by { |row| row[1] }, T::Hash[String, Row])
      batch.each do |path, (size, mtime)|
        @counts.seen += 1
        upsert(path, size, mtime, rows[path])
      end
      rows.each_value { |row| gone << row unless batch.key?(row[1]) }
      remember_subtitles(batch.keys, rows)
      folders.each { |folder| @subtitles.delete(folder) }
      batch.clear
      folders.clear
      @created.clear
    end

    # Known files in folders the walk never listed: folders removed, skipped
    # or unreadable (unread? keeps the last).
    sig { params(present_known: ActiveRecord::Relation, walked: T::Set[String]).returns(T::Array[[ String, String ]]) }
    def unwalked(present_known, walked)
      scope = walked.empty? ? present_known : present_known.where.not("#{FOLDER_OF_PATH} IN (?)", walked.to_a)
      T.cast(scope.pluck(:id, :path), T::Array[[ String, String ]])
    end

    # Each video's sidecar subtitles, as this walk found them, so pressing
    # Play needn't list its folder (Subtitles::Tracks.sidecars). Written
    # only where they changed, compared with what the walk already read —
    # not read again in batches, ~30 queries a scan (Glass, 2026-10-10). A
    # file new to this walk has nothing to compare with.
    sig { params(paths: T::Array[String], rows: T::Hash[String, Row]).void }
    def remember_subtitles(paths, rows)
      paths.each do |path|
        next if @created.include?(path)

        names = sidecars(path)
        known = rows[path]
        next if known && known[5] == names

        MediaFile.unscoped.where(household_id: @library.household_id, path: path)
          .update_all(sidecar_subtitles: names) # rubocop:disable Rails/SkipsModelValidations
      end
    end

    sig { params(path: String).returns(T::Array[String]) }
    def sidecars(path) = Subtitles::Tracks.sidecar_names(path, @subtitles.fetch(File.dirname(path), []))

    sig { params(path: String).returns(T::Boolean) }
    def unread?(path)
      @counts.unread.any? { |unread| path == unread || path.start_with?("#{unread}/") }
    end

    # Yields each wanted video with its size and mtime, and tells
    # `finished` each folder once the walk is done with it.
    sig do
      params(root: String, finished: T.proc.params(dir: String).void,
        block: T.proc.params(path: String, seen: Seen).void).void
    end
    def walk(root, finished, &block)
      raise RootUnavailable, "#{root} isn't readable. Is the share mounted?" unless File.readable?(root)

      if File.file?(root)
        seen = stat_of(root) if wanted_file?(root)
        yield root, seen if seen
        finished.call(File.dirname(root))
        return
      end

      walker = Walker.new(root, skip: ->(name) { name.start_with?(".") || SKIPPED_DIRECTORIES.include?(name) },
        ignore: ->(name) { IGNORED_EXTENSIONS.include?(File.extname(name).downcase) })
      walker.each_file(on_folder: finished) do |path, info|
        name = File.basename(path)
        if Subtitles::Tracks::SIDECAR_EXTENSIONS.key?(File.extname(name).downcase)
          (@subtitles[File.dirname(path)] ||= []) << name
        elsif wanted_file?(path)
          yield path, timestamped(info)
        end
      end
      # A mount dropping mid-walk reads as files going one by one, down to
      # an empty root.
      raise RootUnavailable, "#{root} went from under the scan. Is the share mounted?" if walker.vanished? && Dir.children(root).empty?

      @counts.unread.concat(walker.unread)
    rescue SystemCallError => e
      raise RootUnavailable, "Couldn't read #{root}: #{e.message}"
    end

    sig { params(path: String).returns(T::Boolean) }
    def wanted_file?(path)
      name = File.basename(path)
      return false if name.start_with?(".") # includes macOS ._ resource forks
      return false unless MediaFile.video_path?(path)

      !File.basename(path, ".*").match?(SAMPLE) && !File.basename(File.dirname(path)).casecmp?("sample")
    end

    sig { params(path: String).returns(T.nilable([ Integer, Time ])) }
    def stat_of(path)
      timestamped(File.stat(path))
    rescue Errno::ENOENT
      nil
    end

    sig { params(info: File::Stat).returns([ Integer, Time ]) }
    def timestamped(info) = [ info.size, info.mtime.utc.floor ]

    sig do
      params(path: String, size: Integer, mtime: Time,
        row: T.nilable(Row)).void
    end
    def upsert(path, size, mtime, row)
      if row.nil?
        file = MediaFile.create!(household_id: @library.household_id, library_id: @library.id, path: path,
          size: size, mtime: mtime, state: MediaFile::State::Discovered.serialize, sidecar_subtitles: sidecars(path))
        @created << path
        @counts.added += 1
        @to_probe << file.id
        return
      end

      id, _path, known_size, known_mtime, state = row
      changed = known_size != size || known_mtime.to_i != mtime.to_i
      reappeared = state == MediaFile::State::Missing.serialize
      stuck = state == MediaFile::State::Discovered.serialize
      return unless changed || reappeared || stuck

      MediaFile.unscoped.where(id: id).update_all(size: size, mtime: mtime, missing_since: nil, # rubocop:disable Rails/SkipsModelValidations
        state: MediaFile::State::Discovered.serialize, updated_at: Time.current)
      @counts.changed += 1 if changed || reappeared
      @to_probe << id
    end

    sig { params(ids: T::Array[String]).void }
    def mark_missing(ids)
      return if ids.empty?

      MediaFile.unscoped.where(id: ids).update_all(state: MediaFile::State::Missing.serialize, # rubocop:disable Rails/SkipsModelValidations
        missing_since: Time.current, updated_at: Time.current)
      @counts.missing += ids.size
    end

    # Only on a full scan that saw everything: a targeted scan, or one that
    # couldn't read a folder, saw too little to judge.
    sig { void }
    def purge_expired
      return unless @subpath.nil? && @counts.unread.empty?

      expired = MediaFile.unscoped.where(library_id: @library.id, state: MediaFile::State::Missing.serialize)
        .where(missing_since: ...MediaFile::MISSING_GRACE.ago)
      @counts.purged = expired.count
      expired.destroy_all if @counts.purged.positive?
    end
  end
end
