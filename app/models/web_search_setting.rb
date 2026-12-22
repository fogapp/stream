# typed: strict
# frozen_string_literal: true

# Where the web is searched for a creator (PROPOSAL §5.6): the SearXNG the
# household runs. Configured in Settings › Integrations, never by env var.
class WebSearchSetting < ApplicationRecord
  extend T::Sig
  include HouseholdScoped
  include ConnectionTested

  normalizes :url, with: ->(url) { url.strip.chomp("/") }
  validates :url, presence: true, format: { with: %r{\Ahttps?://[^\s]+\z}, message: "must start with http:// or https://" }
end
