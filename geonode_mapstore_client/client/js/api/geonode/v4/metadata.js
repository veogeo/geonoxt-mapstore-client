/*
 * Copyright 2026, GeoSolutions Sas.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree.
 */

import axios from '@mapstore/framework/libs/ajax';
import isObject from 'lodash/isObject';
import isArray from 'lodash/isArray';
import isEmpty from 'lodash/isEmpty';
import { getDefaultFormState } from '@rjsf/utils';
import validator from '@rjsf/validator-ajv8';
import { METADATA, getEndpointUrl } from './constants';
import { getResourceByPk } from './index';

const uiKeys = (entry) => Object.keys(entry || {}).filter((key) => key.indexOf('ui:') === 0);

const parseUiSchema = (properties = {}) => Object.keys(properties).reduce((result, key) => {
    const entry = properties[key] || {};
    const rootKeys = uiKeys(entry);
    if (rootKeys.length) result[key] = Object.fromEntries(rootKeys.map((uiKey) => [uiKey, entry[uiKey]]));
    if (entry.type === 'array') {
        const nestedKeys = uiKeys(entry.items);
        if (nestedKeys.length) result[key] = Object.fromEntries(nestedKeys.map((uiKey) => [uiKey, entry.items[uiKey]]));
    }
    if (entry.type === 'object') result[key] = { ...result[key], ...parseUiSchema(entry.properties) };
    if (entry.type === 'array' && entry.items?.type === 'object') {
        const nested = parseUiSchema(entry.items.properties);
        result[key] = { ...result[key], ...(!isEmpty(nested) && { items: nested }) };
    }
    return result;
}, {});

let metadataSchemas;
export const getMetadataSchema = () => {
    if (metadataSchemas) return Promise.resolve(metadataSchemas);
    return axios.get(getEndpointUrl(METADATA, 'form-schema')).then(({ data }) => {
        metadataSchemas = { schema: data, uiSchema: parseUiSchema(data?.properties || {}) };
        return metadataSchemas;
    });
};

const removeNullValueRecursive = (metadata = {}, schema = {}) => Object.keys(metadata).reduce((result, key) => {
    const schemaTypes = Array.isArray(schema?.[key]?.type) ? schema[key].type : [schema?.[key]?.type].filter(Boolean);
    if (metadata[key] === null && !schemaTypes.includes('null')) return { ...result, [key]: undefined };
    return {
        ...result,
        [key]: !isArray(metadata[key]) && isObject(metadata[key])
            ? removeNullValueRecursive(metadata[key], schema[key]?.properties || schema[key])
            : metadata[key]
    };
}, {});

export const getMetadataByPk = (pk) => getMetadataSchema().then(({ schema, uiSchema }) => Promise.all([
    axios.get(getEndpointUrl(METADATA, `instances/${pk}`)),
    getResourceByPk(pk)
]).then(([metadataResponse, resource]) => {
    const response = metadataResponse?.data || {};
    const { extraErrors, ...source } = response;
    const metadata = removeNullValueRecursive(source, schema?.properties);
    const formState = getDefaultFormState(validator, schema, metadata, schema, false, { arrayMinItems: { populate: 'never' } });
    return { schema, uiSchema, metadata: formState, resource, extraErrors };
}));

export const updateMetadata = (pk, body) => axios.put(getEndpointUrl(METADATA, `instances/${pk}`), body)
    .then(({ data }) => data);
