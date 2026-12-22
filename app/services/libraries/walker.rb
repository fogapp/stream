# typed: strict
# frozen_string_literal: true

module Libraries
  # Walks a folder on a share, one lstat an entry and one listing a folder
  # (a folder's entries a few at a time, each subfolder listed by the same
  # lookup that found it), telling what's gone from what couldn't be read. Find can't: it skips anything it can't list or
  # stat, so a folder that timed out reads exactly like an empty one, and
  # the Scanner would call everything under it missing.
  #
  # A link to a file is that file. A link to a folder isn't followed, nor is
  # a root that's a link, so nothing is found twice by two ways in.
  class Walker
    extend T::Sig

    # The share's answer that a path isn't there: anything else means it
    # didn't answer.
    GONE = T.let([ Errno::ENOENT, Errno::ENOTDIR ].freeze, T::Array[T.class_of(SystemCallError)])
    # A link that points nowhere is a link, and no video.
    NOWHERE = T.let([ *GONE, Errno::ELOOP ].freeze, T::Array[T.class_of(SystemCallError)])

    # What couldn't be read, folders and files alike: nothing is known about
    # these, or anything under them.
    sig { returns(T::Array[String]) }
    attr_reader :unread

    # skip: a folder not to go into. ignore: a name that can only be a file
    # the caller has no use for (artwork, an .nfo), so isn't looked up at
    # all: most of a library's entries, each a round trip to the share.
    sig do
      params(root: String, skip: T.proc.params(name: String).returns(T::Boolean),
        ignore: T.proc.params(name: String).returns(T::Boolean)).void
    end
    def initialize(root, skip:, ignore: ->(_name) { false })
      @root = root
      @skip = skip
      @ignore = ignore
      @unread = T.let([], T::Array[String])
      @vanished = T.let(false, T::Boolean)
      @on_folder = T.let(nil, T.nilable(T.proc.params(dir: String).void))
    end

    # Each file under the root, in path order. Not being able to read the
    # root itself raises: there's nothing to go on.
    #
    # on_folder is told each folder that was listed, once every entry
    # directly in it has been yielded (or noted unread), so a caller can
    # finish with a folder's files without holding the whole walk's: a
    # folder is told after its subfolders, and the root last of all.
    sig do
      params(on_folder: T.nilable(T.proc.params(dir: String).void),
        block: T.proc.params(path: String, info: File::Stat).void).void
    end
    def each_file(on_folder: nil, &block)
      @on_folder = on_folder
      visit(@root, Dir.children(@root).sort, &block) if File.lstat(@root).directory?
    end

    # Something listed was gone by the time it was looked at: a move under
    # way, or a share dropping off, for the caller to tell apart.
    sig { returns(T::Boolean) }
    def vanished? = @vanished

    private

    sig { params(dir: String, names: T::Array[String], block: T.proc.params(path: String, info: File::Stat).void).void }
    def visit(dir, names, &block)
      paths = names.reject { |name| @ignore.call(name) }.map { |name| File.join(dir, name) }
      looked = Parallel.map(paths) { |path| look(path) }
      paths.zip(looked).each do |path, (info, trouble, children)|
        next if noted?(path, trouble) || info.nil?

        if !info.directory?
          yield path, info
        elsif children
          visit(path, children, &block)
        end
      end
      @on_folder&.call(dir)
    end

    # What a look found wrong, kept by the walking thread: lookups run a few
    # at a time and mustn't share the lists.
    sig { params(path: String, trouble: T.nilable(Symbol)).returns(T::Boolean) }
    def noted?(path, trouble)
      case trouble
      when :gone then @vanished = true
      when :unread then @unread << path
      else return false
      end
      true
    end

    # The entry's stat (a link's, through it), or why there isn't one; and,
    # for a folder to go into, what's in it. Listed here, with the lookups a
    # few at a time, not by the walking thread one folder after another:
    # those listings were most of a scan's time (Glass, 2026-12-13: p95
    # 1.1 min, 58% of it in Dir.open and Dir.children). A folder that can't
    # be listed is unread (or gone) like an entry that can't be looked up.
    sig { params(path: String).returns([ T.nilable(File::Stat), T.nilable(Symbol), T.nilable(T::Array[String]) ]) }
    def look(path)
      info = File.lstat(path)
      return [ through_link(path), nil, nil ] if info.symlink?
      return [ info, nil, nil ] if !info.directory? || @skip.call(File.basename(path))

      [ info, nil, Dir.children(path).sort ]
    rescue *GONE
      [ nil, :gone, nil ]
    rescue SystemCallError
      [ nil, :unread, nil ]
    end

    sig { params(path: String).returns(T.nilable(File::Stat)) }
    def through_link(path)
      info = File.stat(path)
      info.directory? ? nil : info
    rescue *NOWHERE
      nil
    end
  end
end
