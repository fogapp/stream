# frozen_string_literal: true

# A pool of the household's machines is think's now (think:docs/
# transcoding.md), where it was fog's: the transcoder that stands for one
# is keyed by the pool's name, whoever provides it.
class RenameFogPoolToPoolOnTranscodeNodes < ActiveRecord::Migration[8.1]
  def change
    # The column's index, named for it, is renamed with it.
    rename_column :transcode_nodes, :fog_pool, :pool
  end
end
