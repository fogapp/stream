# typed: strict
# frozen_string_literal: true

module Vectors
  # A show's vector, read and written apart from the show (see Vectors).
  class Show < ApplicationRecord
    self.table_name = "shows"

    has_neighbors :embedding
  end
end
