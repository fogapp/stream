# frozen_string_literal: true

# Who asked for a download, and whether its channel's own poll has got as
# far as it (PROPOSAL §5.4). Rows from before this count as the poll's,
# which is how the poll has always read them.
class SayWhoAskedForAYoutubeDownload < ActiveRecord::Migration[8.1]
  def change
    add_column :youtube_downloads, :source, :string, null: false, default: "channel"
    add_column :youtube_downloads, :polled, :boolean, null: false, default: true
  end
end
