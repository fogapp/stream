# typed: strict
# frozen_string_literal: true

module Vectors
  # A film's vector, read and written apart from the film (see Vectors).
  class Movie < ApplicationRecord
    self.table_name = "movies"

    has_neighbors :embedding
  end
end
