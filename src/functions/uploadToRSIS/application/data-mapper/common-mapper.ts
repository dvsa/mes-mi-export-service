import { ResultUpload } from '../result-client';
import {
  field,
  optionalBoolean,
  optional,
  mandatory,
  MissingTestResultDataError,
  addIfSet,
  addIfDefined,
} from './data-mapper';
import moment = require('moment');
import { get } from 'lodash';
import { TestResultSchemasUnion } from '@dvsa/mes-test-schema/categories';
import { CategoryCode } from '@dvsa/mes-test-schema/categories/common';
import { formatApplicationReference } from '@dvsa/mes-microservice-common/domain/tars';
import { trimTestCategoryPrefix } from '@dvsa/mes-microservice-common/domain/trim-test-category-prefix';
import { formatRekeyReason, formatIpadIssueReason } from './rekey-reason-mapper';
import { TestCategory } from '@dvsa/mes-test-schema/category-definitions/common/test-category';
import { determineDl25TestType } from '@dvsa/mes-microservice-common/application/utils/dl25-test-type';

import {
  DataField,
  ChannelIndicator,
  BooleanAsNumber,
  ResultIndicator,
  Language,
  FormType, DataFieldValue,
} from '../../domain/mi-export-data';

export const ftaActivityCode = '51';

/**
 * Maps data common to all test categories.
 *
 * @param result The MES test result
 * @returns The mapped MI Export data
 * @throws MissingTestResultDataError If mandatory data missing from MES test result
 */
export const mapCommonData = (result: ResultUpload): DataField[] => {
  const r: TestResultSchemasUnion = result.testResult;
  const category: CategoryCode = r.category;

  const testType = determineDl25TestType(category) as DataFieldValue;
  if (!testType) {
    throw new Error(`Unsupported test category ${category}`);
  }

  // test slot start date time from TARS is in local timezone, not UTC
  const testDateTime = moment(r.journalData.testSlotAttributes.start, 'YYYY-MM-DDTHH:mm:ss');
  const mappedFields: DataField[] = [
    field('CHANNEL_INDICATOR', r.rekey ? ChannelIndicator.MES_REKEY : ChannelIndicator.MES),
    //  unused - REC_TYPE
    //  unused - REC_NO
    field('FORM_TYPE', FormType.MES),
    field('DRIVING_SCHOOL_CANDIDATE', formatDrivingSchoolCandidate(result)),
    field('SPECIAL_NEEDS', optionalBoolean(r, 'testSummary.D255')),
    field('APP_REF_NO', Number(formatApplicationReference(r.journalData.applicationReference))),
    // unused - DRIVER_NO_DOB
    field('DATE_OF_TEST', testDateTime.format('YYMMDD')),
    field('TIME', testDateTime.format('HHmm')),
    field('DTC_AUTHORITY_CODE', get(r, 'journalData.testCentre.costCode', null)),

    // Note: when we add functionality for examiner to change the test cetegory (e.g. candidate turned up with
    // wrong size vehicle, and test still goes ahead) this field is what the test category is changed to
    field('TEST_CATEGORY_TYPE', trimTestCategoryPrefix(r.category)),

    field('EXTENDED_TEST', optionalBoolean(r, 'journalData.testSlotAttributes.extendedTest')),
    field('TEST_TYPE', determineDl25TestType(result.testResult.category) as DataFieldValue),
    // ADI_NUMBER is optional field set below
    // unused - ADI_REF_CODE
    field('ACCOMPANIED_BY_DSA', optionalBoolean(r, 'accompaniment.supervisor')),
    field('ACCOMPANIED_BY_ADI', optionalBoolean(r, 'accompaniment.ADI')),
    field('ACCOMPANIED_BY_INTERPRETER', optionalBoolean(r, 'accompaniment.interpreter')),
    field('ACCOMPANIED_BY_OTHER', optionalBoolean(r, 'accompaniment.other')),
    field('VISITING_EXAMINER', optionalBoolean(r, 'journalData.testSlotAttributes.examinerVisiting')),

    // Note: if we add functionality to transfer tests at short notice (without telling TARS)
    // then set this change marker to true
    field('SHORT_NOTICE_EXAMINER', optionalBoolean(r, 'changeMarker')),

    field('BOOKED_STAFF_NO', mandatory(r, 'examinerBooked').toString()),
    field('STAFF_NO', mandatory(r, 'examinerConducted').toString()),
    field('KEYED_STAFF_NO', mandatory(r, 'examinerKeyed').toString()),

    field('TEST_RESULT', formatResult(result)),
    field('TOTAL_FAULTS', optional(r, 'testData.faultSummary.totalDrivingFaults', 0)),

    // Note: use 99 if no route recorded (e.g. if test terminated early/eyesight failed)
    field('ROUTE_NUMBER', optional(r, 'testSummary.routeNumber', 99)),

    field('EXAMINER_ACTION_VERBAL', optionalBoolean(r, 'testData.ETA.verbal')),
    field('EXAMINER_ACTION_PHYSICAL', optionalBoolean(r, 'testData.ETA.physical')),

    field('EXAMINER_ACTION_PHYSICAL_STEERING_CONTROL', optionalBoolean(r, 'testData.ETA.physicalType.steeringControl')),
    field('EXAMINER_ACTION_PHYSICAL_HANDBRAKE', optionalBoolean(r, 'testData.ETA.physicalType.handbrake')),
    field('EXAMINER_ACTION_PHYSICAL_FOOTBRAKE', optionalBoolean(r, 'testData.ETA.physicalType.footbrake')),
    field('EXAMINER_ACTION_PHYSICAL_OTHER', optionalBoolean(r, 'testData.ETA.physicalType.other')),
    field('EXAMINER_ACTION_PHYSICAL_OTHER_COMMENT', optional(r, 'testData.ETA.physicalType.otherText', null)),

    field('DUAL_CONTROL_IND', optionalBoolean(r, 'vehicleDetails.dualControls')),
    //  unused - SURVEY_A_INDxxx
    //  unused - SURVEY_B_IND
    //  unused - SURVEY_C_IND
    //  unused - SURVEY_D_IND
    //  unused - SURVEY_E_IND
    //  unused - SURVEY_F_IND
    //  unused - SURVEY_G_IND
    //  unused - SURVEY_H_IND
    field('DEBRIEF_WITNESSED', optionalBoolean(r, 'testSummary.debriefWitnessed')),

    // debrief is always given (even to explain why test is being terminated), unless candidate didn't turn up
    field('DEBRIEF_GIVEN', r.activityCode === ftaActivityCode ? 0 : 1),

    field('ACTIVITY_CODE', Number(r.activityCode)),
    // PASS_CERTIFICATE is optional field set below
    field('LICENCE_RECEIVED', optionalBoolean(r, 'passCompletion.provisionalLicenceProvided')),
    // DOB is optional field set below as found not to always be populated in TARS live
    // CANDIDATE_FORENAMES is optional field set below (not populated if DVLA data bad in TARS)
    field('CANDIDATE_INDIVIDUAL_ID', mandatory(r, 'journalData.candidate.candidateId')),
    // CANDIDATE_POST_CODE is optional field set below as found not to always be populated in TARS live
    field('CANDIDATE_SURNAME', mandatory(r, 'journalData.candidate.candidateName.lastName')),
    // CANDIDATE_TITLE is optional field set below (not populated if DVLA data bad in TARS)
    field('DRIVER_NUMBER', mandatory(r, 'journalData.candidate.driverNumber')),
    // unused - EXAMINER_FORENAMES
    // unused - EXAMINER_PERSON_ID
    // unused - EXAMINER_POST_CODE
    // unused - EXAMINER_SURNAME
    // unused - EXAMINER_TITLE

    // Note: when we add functionality for examiner to change the test cetegory (e.g. candidate turned up with
    // wrong size vehicle, and test still goes ahead) this field is what the test category is changed to
    field('TEST_CATEGORY_REF', r.category),

    // unused - TEST_CENTRE_AREA_COST_CODE
    // unused - TEST_CENTRE_AREA_NAME
    // unused - TEST_CENTRE_COUNTRY_DESC
    // unused - TEST_CENTRE_COUNTRY_ID
    field('TEST_CENTRE_ID', get(r, 'journalData.testCentre.centreId', null)),
    // unused - TEST_CENTRE_LOCAL_AUTH_CODE
    // unused - TEST_CENTRE_LOCAL_AUTH_ID
    // unused - TEST_CENTRE_LOCAL_AUTH_NAME
    // unused - TEST_CENTRE_NAME
    // unused - TEST_CENTRE_SECTOR_AREA_ID
    // unused - TEST_CENTRE_SECTOR_DESC
    // unused - TEST_CENTRE_SECTOR_ID
    // unused - TEST_CENTRE_MAIN_COST_CODE
    // unused - TEST_CENTRE_MAIN_LA_ID
    field('VEHICLE_SLOT_TYPE', get(r, 'journalData.testSlotAttributes.vehicleTypeCode', null)),
    field('WELSH_FORM_IND', formatLanguage(result)),
    // unused - IMAGE_REFERENCE
    // unused - DATA_VALIDATION_FLAGS
    // unused - AUDIT_DATA
    // unused - TOTAL_DATA_KEYSTROKES
    // unused - TOTAL_FUNCTION_KEYSTROKES
    // ETHNICITY is optional field set below
    // unused - COA_LICENCE
    // unused - NO_LICENCE
    // VEHICLE_REGISTRATION is optional field set below
    field('ECO_SAFE_COMPLETED', optionalBoolean(r, 'testData.eco.completed')),
    field('ECO_SAFE_CONTROL', optionalBoolean(r, 'testData.eco.adviceGivenControl')),
    // unused - ECO_SAFE_COVERED
    field('ECO_SAFE_PLANNING', optionalBoolean(r, 'testData.eco.adviceGivenPlanning')),
    // unused - INSTRUCTOR_CERT
    field('INSURANCE_DECLARATION_ACCEPTED', optionalBoolean(r, 'preTestDeclarations.insuranceDeclarationAccepted')),
    field('RESIDENCY_DECLARATION_ACCEPTED', optionalBoolean(r, 'preTestDeclarations.residencyDeclarationAccepted')),
    field('HEALTH_DECLARATION_ACCEPTED', optionalBoolean(r, 'postTestDeclarations.healthDeclarationAccepted')),
    field('PASS_CERT_RECEIVED', optionalBoolean(r, 'postTestDeclarations.passCertificateNumberReceived')),
    field('NO_WRITE_UP', result.autosaved),
  ];

  // add the optional fields, only if set
  addIfDefined(mappedFields, 'TRUE_LIKENESS', formatTrueLikeness(result));
  addIfSet(mappedFields, 'ADI_NUMBER', formatInstructorPRN(result, category));
  addIfSet(mappedFields, 'PASS_CERTIFICATE', optional(r, 'passCompletion.passCertificateNumber', null));
  addIfSet(mappedFields, 'CANDIDATE_FORENAMES', optional(r, 'journalData.candidate.candidateName.firstName', null));
  addIfSet(mappedFields, 'CANDIDATE_POST_CODE', optional(r, 'journalData.candidate.candidateAddress.postcode', null));
  addIfSet(mappedFields, 'DOB', formatDateOfBirth(result));
  addIfSet(mappedFields, 'CANDIDATE_TITLE', optional(r, 'journalData.candidate.candidateName.title', null));
  addIfSet(mappedFields, 'ETHNICITY', optional(r, 'journalData.candidate.ethnicityCode', null));
  addIfSet(mappedFields, 'GENDER', optional(r, 'journalData.candidate.gender', null));
  addIfSet(mappedFields, 'VEHICLE_REGISTRATION', optional(r, 'vehicleDetails.registrationNumber', null));
  addIfSet(mappedFields, 'CANDIDATE_PHYSICAL_DESCRIPTION', optional(r, 'testSummary.candidateDescription', null));
  addIfSet(mappedFields, 'WEATHER_CONDITIONS', optional(r, 'testSummary.weatherConditions', []).join('|'));
  addIfSet(mappedFields, 'CANDIDATE_IDENTIFICATION', optional(r, 'testSummary.identification', null));
  addIfSet(mappedFields, 'ADDITIONAL_INFORMATION', optional(r, 'testSummary.additionalInformation', null));
  addIfSet(mappedFields, 'COMMUNICATION_METHOD', optional(r, 'communicationPreferences.communicationMethod', null));
  addIfSet(mappedFields, 'COMMUNICATION_EMAIL', optional(r, 'communicationPreferences.updatedEmail', null));

  addIfSet(mappedFields, 'REKEY_TIMESTAMP', formatRekeyDateTime(result));
  addIfSet(mappedFields, 'REKEY_REASONS', formatRekeyReason(optional(r, 'rekeyReason', null)));
  addIfSet(mappedFields, 'IPAD_ISSUE_REASON', formatIpadIssueReason(optional(r, 'rekeyReason', null)));
  addIfSet(mappedFields, 'OTHER_REKEY_REASON', optional(r, 'rekeyReason.other.reason', null));

  return mappedFields;
};

/**
 * Formats optional instructor PRN as a string.
 *
 * @param result The MES test result
 * @param {CategoryCode} category
 * @returns The PRN (as a string), or ``null``
 */
const formatInstructorPRN = (result: ResultUpload, category: CategoryCode): string | null => {
  let path: string;

  if (category === TestCategory.ADI2) {
    path = 'testResult.trainerDetails.trainerRegistrationNumber';
  } else {
    path = 'testResult.instructorDetails.registrationNumber';
  }

  const prn = get(result, path, null) as (number | null);
  if (prn) {
    return prn.toString();
  }
  return null;
};

/**
 * Formats the test result.
 *
 * @param result The MES test result
 * @returns The result (pass/fail/none)
 */
export const formatResult = (result: ResultUpload): ResultIndicator => {
  const activityCode = Number(result.testResult.activityCode);
  if (activityCode === 1) {
    return ResultIndicator.Pass;
  }

  if (activityCode >= 2 && activityCode <= 5) {
    return ResultIndicator.Fail;
  }

  return ResultIndicator.None;
};

/**
 * Formats the language.
 *
 * @param result The MES test result
 * @returns The language indicator
 */
export const formatLanguage = (result: ResultUpload): Language => {
  const language = get(result, 'testResult.communicationPreferences.conductedLanguage', null);
  if (language) {
    if (language === 'English') {
      return Language.English;
    }
    return Language.Welsh;
  }
  throw new MissingTestResultDataError('testResult.communicationPreferences.conductedLanguage');
};

/**
 * Formats the candidate's date of birth.
 *
 * @param result The MES test result
 * @returns The language indicator
 */
export const formatDateOfBirth = (result: ResultUpload): Date | null => {
  const dob = get(result, 'testResult.journalData.candidate.dateOfBirth', null);
  return dob ? moment(dob, 'YYYY-MM-DD').toDate() : <null>dob;
};

/**
 * Formats the rekeyDatee
 *
 * @param result The MES test result
 * @returns The formatted date
 */
export const formatRekeyDateTime = (result: ResultUpload): Date | null => {
  const rekeyDateText = get(result, 'testResult.rekeyDate', null);
  if (rekeyDateText) {
    return moment(rekeyDateText, 'YYYY-MM-DDTHH:mm:ss').toDate();
  }
  return null;
};

export const formatDrivingSchoolCandidate = (result: ResultUpload): BooleanAsNumber => {
  const isDrivingSchoolBike = get(result, 'testResult.vehicleDetails.schoolBike', false);
  const isDrivingSchoolCar = get(result, 'testResult.vehicleDetails.schoolCar', false);
  return (isDrivingSchoolBike || isDrivingSchoolCar) ? 1 : 0;
};

export const formatTrueLikeness = (result: ResultUpload): BooleanAsNumber => {
  const trueLikeness: boolean = get(result, 'testResult.testSummary.trueLikenessToPhoto', false);
  return trueLikeness ? 1 : 0;
};
