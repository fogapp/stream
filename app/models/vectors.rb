# typed: strict
# frozen_string_literal: true

# Every title's and video's vector (PROPOSAL §7.1, §5.4), read and written
# through these models only. Movie, Show and Video ignore the column, so a
# card, a grid or Home never carries 512 floats it doesn't show; "More like
# this" asks here for the nearest ids and loads just those.
module Vectors
  extend T::Sig

  Title = T.type_alias { T.any(::Movie, ::Show, ::Video) }
  Model = T.type_alias { T.any(T.class_of(Vectors::Movie), T.class_of(Vectors::Show), T.class_of(Vectors::Video)) }

  sig { params(model: T.class_of(ApplicationRecord)).returns(Model) }
  def self.for(model)
    if model <= ::Movie then Vectors::Movie
    elsif model <= ::Show then Vectors::Show
    elsif model <= ::Video then Vectors::Video
    else raise ArgumentError, "#{model} has no vector"
    end
  end

  # The title's vector, nil before it's made (or when there was nothing to
  # make it from).
  sig { params(title: Title).returns(T.nilable(T::Array[Float])) }
  def self.of(title)
    self.for(title.class).where(id: title.id).pick(:embedding)
  end

  sig { params(title: Title, vector: T.nilable(T::Array[Float])).void }
  def self.store(title, vector)
    self.for(title.class).where(id: title.id).update_all(embedding: vector, embedded_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
  end

  # The ids among `titles` that have a vector.
  sig { params(titles: T::Array[Title]).returns(T::Set[String]) }
  def self.present(titles)
    titles.group_by(&:class).flat_map do |model, some|
      self.for(model).where(id: some.map(&:id)).where.not(embedding: nil).pluck(:id)
    end.to_set
  end

  # Candidates the index looks at when it can't keep scanning: enough that
  # filtering down to what a profile may watch still leaves a row.
  EF_SEARCH = 200

  # The nearest of `scope` (a relation of one title model) to `vector`, by
  # cosine distance, nearest first: their ids and distances.
  #
  # The HNSW index hands back its ef_search nearest (40 unless told) and the
  # filter runs after: a profile that has finished much, or may see little,
  # got fewer than asked for, and "Because you watched" dropped its row.
  # pgvector 0.8 keeps scanning until the filter is satisfied.
  sig { params(scope: T.untyped, vector: T::Array[Float], limit: Integer).returns(T::Array[[ String, Float ]]) }
  def self.nearest(scope, vector, limit:)
    model = self.for(scope.klass)
    model.transaction do
      connection = model.connection
      if iterative_scan?
        connection.execute("SET LOCAL hnsw.iterative_scan = strict_order")
      else
        connection.execute("SET LOCAL hnsw.ef_search = #{EF_SEARCH}")
      end
      T.unsafe(model.where(id: scope.select(:id)).select(:id)).nearest_neighbors(:embedding, vector, distance: "cosine").limit(limit).to_a
        .map { |row| [ row.id, T.unsafe(row).neighbor_distance.to_f ] }
    end
  end

  # pgvector 0.8 or later: asked once a process.
  sig { returns(T::Boolean) }
  def self.iterative_scan?
    @iterative_scan = T.let(@iterative_scan, T.nilable(T::Boolean))
    return @iterative_scan unless @iterative_scan.nil?

    version = ActiveRecord::Base.connection.select_value("SELECT extversion FROM pg_extension WHERE extname = 'vector'").to_s
    @iterative_scan = Gem::Version.new(version.presence || "0") >= Gem::Version.new("0.8")
  end
end
