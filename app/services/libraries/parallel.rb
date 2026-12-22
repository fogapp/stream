# typed: strict
# frozen_string_literal: true

module Libraries
  # Filesystem lookups a few at a time. A stat over the NAS is a round trip
  # that leaves the CPU idle, and a library is thousands of them: one after
  # another they were most of a scan's time (Glass, 2026-10-22: p95 26 s,
  # 85% of it in File.stat; 2026-11-24: ScanLibraryJob p95 125 s).
  #
  # The lookups run on one set of threads kept for the life of the process,
  # shared by every scan in it. A walk asks for one map a folder, and new
  # threads for each were thousands of threads a scan, each with a stack to
  # map and, under glibc's malloc, an arena that kept its memory after the
  # thread was gone (Glass, 2026-12-19: a worker held 1.2-2.1 GB between
  # scans).
  module Parallel
    extend T::Sig

    # How many lookups are in flight at once, across every scan in the
    # process: enough to hide the share's latency, few enough not to swamp it.
    AT_ONCE = 8

    Task = T.type_alias { [ T::Array[T.untyped], T.proc.params(item: T.untyped).returns(T.untyped), Thread::Queue, Integer ] }

    @tasks = T.let(Thread::Queue.new, Thread::Queue)
    @threads = T.let([], T::Array[Thread])
    @pid = T.let(nil, T.nilable(Integer))
    @lock = T.let(Mutex.new, Mutex)

    # `items` mapped AT_ONCE at a time, in order. The block must not touch
    # shared state: return what it found and let the caller apply it. Nor
    # may it call map itself: it runs on the threads that would answer.
    sig do
      type_parameters(:In, :Out)
        .params(items: T::Array[T.type_parameter(:In)], blk: T.proc.params(item: T.type_parameter(:In)).returns(T.type_parameter(:Out)))
        .returns(T::Array[T.type_parameter(:Out)])
    end
    def self.map(items, &blk)
      return items.map(&blk) if items.size < 2

      tasks = ensure_threads
      slices = items.each_slice((items.size / AT_ONCE.to_f).ceil).to_a
      done = Thread::Queue.new
      slices.each_with_index { |slice, index| tasks << [ slice, blk, done, index ] }
      results = Array.new(slices.size)
      slices.size.times do
        index, values, error = done.pop
        raise error if error

        results[index] = values
      end
      results.flatten(1)
    end

    # Started on first use, and again in a process forked after them: a
    # fork keeps none of its parent's threads.
    sig { returns(Thread::Queue) }
    def self.ensure_threads
      @lock.synchronize do
        return @tasks if @pid == Process.pid

        @tasks = Thread::Queue.new
        tasks = @tasks
        @threads = Array.new(AT_ONCE) do |n|
          Thread.new { work(tasks) }.tap { |thread| thread.name = "libraries-parallel-#{n}" }
        end
        @pid = Process.pid
        @tasks
      end
    end
    private_class_method :ensure_threads

    sig { params(tasks: Thread::Queue).void }
    def self.work(tasks)
      loop do
        slice, blk, done, index = T.let(tasks.pop, Task)
        begin
          done << [ index, slice.map(&blk), nil ]
        rescue Exception => e # rubocop:disable Lint/RescueException -- handed to the caller, who raises it
          done << [ index, nil, e ]
        end
      end
    end
    private_class_method :work
  end
end
