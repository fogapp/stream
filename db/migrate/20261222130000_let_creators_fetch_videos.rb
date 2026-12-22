# frozen_string_literal: true

# Videos downloaded for a creator (PROPOSAL §5.6): how much disk they may
# take, how far back an included channel goes, what someone picked, and
# whose download each one is.
class LetCreatorsFetchVideos < ActiveRecord::Migration[8.1]
  def change
    add_column :creators, :disk_budget_gb, :integer, null: false, default: 100
    add_column :creators, :get_shorts, :boolean, null: false, default: false
    add_column :creator_channels, :get_since, :datetime
    add_column :creator_videos, :picked_at, :datetime
    add_reference :youtube_downloads, :creator, type: :uuid, foreign_key: { on_delete: :nullify }
    # A folder made only to hold what was found for a creator.
    add_column :channels, :for_creator, :boolean, null: false, default: false
  end
end
