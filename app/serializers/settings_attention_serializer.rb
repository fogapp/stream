# typed: strict
# frozen_string_literal: true

# What in Settings wants a look: one item per problem, with its section.
module SettingsAttentionSerializer
  extend T::Sig

  sig { params(items: T::Array[SettingsAttention::Item]).returns(T::Hash[Symbol, T.untyped]) }
  def self.json(items)
    { items: items.map { |item| { section: item.section, reason: item.reason } } }
  end
end
