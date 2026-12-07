# typed: strict
# frozen_string_literal: true

module Vectors
  # A video's vector, read and written apart from the video (see Vectors).
  class Video < ApplicationRecord
    self.table_name = "videos"

    has_neighbors :embedding
  end
end
