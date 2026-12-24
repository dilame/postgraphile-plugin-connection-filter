import type {
  PgCodecAttribute,
  PgCodecWithAttributes,
  PgConditionCapableParent,
  PgResource,
} from "@dataplan/pg";
import type { GraphQLInputObjectType } from "graphql";
import type { SQL } from "pg-sql2";
import { isEmpty } from "./utils";
import { EXPORTABLE } from "./EXPORTABLE";

import { version } from "./version";

const pgConnectionFilterApplyAttribute = EXPORTABLE(
  (isEmpty) =>
    (
      PgCondition: GraphileBuild.Build["dataplanPg"]["PgCondition"],
      fieldName: string,
      attributeName: string,
      attribute: PgCodecAttribute,
      connectionFilterAllowEmptyObjectInput: boolean | undefined,
      connectionFilterAllowNullInput: boolean | undefined,
      viaResource: PgResource | null,
      sql: GraphileBuild.Build["sql"],
      queryBuilder: PgConditionCapableParent,
      value: unknown
    ) => {
      if (value === undefined) {
        return;
      }
      if (!connectionFilterAllowEmptyObjectInput && isEmpty(value)) {
        throw Object.assign(
          new Error("Empty objects are forbidden in filter argument input."),
          {
            //TODO: mark this error as safe
          }
        );
      }
      if (!connectionFilterAllowNullInput && value === null) {
        throw Object.assign(
          new Error("Null literals are forbidden in filter argument input."),
          {
            //TODO: mark this error as safe
          }
        );
      }
      const condition = new PgCondition(queryBuilder);
      if (viaResource) {
        // The attribute is on a related table. We might be inside `or` or
        // another relation's filter, so we can't join to it.
        const { relation, ...target } = viaResource.resolveVia(
          attribute.via!,
          attributeName
        );
        const { remoteResource, localAttributes, remoteAttributes } = relation;
        const $subQuery = condition.existsPlan({
          tableExpression: remoteResource.from as SQL,
          alias: remoteResource.name,
        });
        localAttributes.forEach((localAttribute, i) => {
          $subQuery.where(
            sql`${condition.alias}.${sql.identifier(localAttribute)} = ${
              $subQuery.alias
            }.${sql.identifier(remoteAttributes[i])}`
          );
        });
        $subQuery.ignoreUnlessAmended();
        $subQuery.extensions.pgFilterAttribute = {
          fieldName,
          attributeName: target.attributeName,
          attribute: target.attribute,
        };
        return $subQuery;
      }
      condition.extensions.pgFilterAttribute = {
        fieldName,
        attributeName,
        attribute,
      };
      return condition;
    },
  [isEmpty],
  "pgConnectionFilterApplyAttribute"
);

export const PgConnectionArgFilterAttributesPlugin: GraphileConfig.Plugin = {
  name: "PgConnectionArgFilterAttributesPlugin",
  version,

  schema: {
    entityBehavior: {
      pgCodecAttribute: "attribute:filterBy",
    },

    hooks: {
      GraphQLInputObjectType_fields(inFields, build, context) {
        let fields = inFields;
        const {
          inflection,
          connectionFilterOperatorsDigest,
          dataplanPg: { PgCondition },
          sql,
          EXPORTABLE,
        } = build;
        const {
          fieldWithHooks,
          scope: { pgCodec: rawCodec, isPgConnectionFilter },
        } = context;

        if (!isPgConnectionFilter || !rawCodec || !rawCodec.attributes) {
          return fields;
        }
        const codec = rawCodec as PgCodecWithAttributes;

        for (const [attributeName, attribute] of Object.entries(
          codec.attributes
        )) {
          if (
            !build.behavior.pgCodecAttributeMatches(
              [codec, attributeName],
              "attribute:filterBy"
            )
          ) {
            continue;
          }
          const fieldName = inflection.attribute({ codec, attributeName });
          const digest = connectionFilterOperatorsDigest(attribute.codec);
          if (!digest) {
            continue;
          }
          const OperatorsType = build.getTypeByName(
            digest.operatorsTypeName
          ) as GraphQLInputObjectType;
          if (!OperatorsType) {
            continue;
          }
          const {
            connectionFilterAllowEmptyObjectInput,
            connectionFilterAllowNullInput,
          } = build.options;
          const viaResource = attribute.via
            ? build.pgTableResource(codec)
            : null;
          fields = build.extend(
            fields,
            {
              [fieldName]: fieldWithHooks(
                {
                  fieldName,
                  pgFieldAttributeName: attributeName,
                  isPgConnectionFilterField: true,
                },
                () => ({
                  description: `Filter by the object’s \`${fieldName}\` field.`,
                  type: OperatorsType,
                  apply: EXPORTABLE(
                    (
                      PgCondition,
                      attribute,
                      attributeName,
                      connectionFilterAllowEmptyObjectInput,
                      connectionFilterAllowNullInput,
                      fieldName,
                      pgConnectionFilterApplyAttribute,
                      sql,
                      viaResource
                    ) =>
                      function (
                        queryBuilder: PgConditionCapableParent,
                        value: unknown
                      ) {
                        return pgConnectionFilterApplyAttribute(
                          PgCondition,
                          fieldName,
                          attributeName,
                          attribute,
                          connectionFilterAllowEmptyObjectInput,
                          connectionFilterAllowNullInput,
                          viaResource,
                          sql,
                          queryBuilder,
                          value
                        );
                      },
                    [
                      PgCondition,
                      attribute,
                      attributeName,
                      connectionFilterAllowEmptyObjectInput,
                      connectionFilterAllowNullInput,
                      fieldName,
                      pgConnectionFilterApplyAttribute,
                      sql,
                      viaResource,
                    ]
                  ),
                })
              ),
            },
            "Adding attribute-based filtering"
          );
        }

        return fields;
      },
    },
  },
};
