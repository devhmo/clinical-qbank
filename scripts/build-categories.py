#!/usr/bin/env python3
"""Group the existing topic catalog under subject-specific library categories."""

import json
import re
from pathlib import Path

DIST = Path(__file__).resolve().parents[1] / "dist"

# Each row is a category label and matching topic IDs. @system matches an existing
# system tag. The same topic can match multiple categories in the same subject.
RULES = {
    "obstetrics": """
        Basics of obstetrics and gynecology | ob_gyn__history_and_physical_examination|the_placenta__umbilical_cord__and_amniotic_sac
        Pregnancy and prenatal care | pregnancy|prenatal_care|prenatal_and_postnatal_physiology|high_risk_pregnancies|late_term_and_postterm_pregnancy|multifetal_gestation|ectopic_pregnancy|hemolytic_disease_of_the_fetus_and_newborn|pharmacotherapy_during_pregnancy|induced_abortion|maternal_complications_during_pregnancy|pregnancy_associated_liver_diseases|prevention_of_neonatal_group_b_streptococcal_infections
        Pregnancy-associated disorders | pregnancy_associated_liver_diseases|hypertensive_pregnancy_disorders|diabetes_mellitus_in_pregnancy|maternal_complications_during_pregnancy|pregnancy_loss|gestational_trophoblastic_disease|antepartum_hemorrhage|teratogenesis|fetal_growth_restriction|congenital_torch_infections|peripartum_cardiomyopathy|polyhydramnios|oligohydramnios
        Labor, delivery, and associated disorders | (?:abnormal|normal)_labor_and_delivery|cesarean_delivery|perinatal_asphyxia_and_hypoxic_ischemic_encephalopathy|uterine_rupture|preterm_labor_and_birth|birth_traumas
        Puerperium | postpartum_.*|infant_nutrition_and_breastfeeding
    """,
    "gynecology": """
        Basics of obstetrics and gynecology | female_sex_hormones|dysmenorrhea|development_of_the_reproductive_system|female_reproductive_organs|the_menstrual_cycle|amenorrhea|ob_gyn__history_and_physical_examination|diagnostic_procedures_in_gynecology
        Menstrual cycle and associated disorders | vaginal_bleeding|dysmenorrhea|primary_ovarian_insufficiency|abnormal_uterine_bleeding|amenorrhea|the_menstrual_cycle|menopause|endometriosis|adenomyosis|polycystic_ovary_syndrome|ovarian_cysts|ovarian_torsion|premenstrual_disorders|functional_hypothalamic_amenorrhea|pelvic_pain
        Sexuality and sexual development disorders | anomalies_of_the_female_genital_tract|differences__disorders__of_sex_development|dyspareunia_in_women
        Fertility, contraception, and reproductive endocrinology | contraception|family_planning|infertility|endometriosis|polycystic_ovary_syndrome|primary_ovarian_insufficiency
        Gynecological infectious diseases | pelvic_inflammatory_disease|cervicitis|anogenital_warts|bartholin_gland_cyst_and_abscess|vulvovaginitis
        Urogynecology | stress_urinary_incontinence|pelvic_organ_prolapse
        Neoplastic disorders | breast_cancer|cervical_cancer_screening|invasive_cervical_cancer|adnexal_mass|overview_of_ovarian_tumors|ovarian_cancer|uterine_leiomyoma|benign_and_premalignant_lesions_of_the_endometrium|endometrial_cancer|vulvar_and_vaginal_cancer
        Breast disorders | @breast
        Pregnancy and prenatal care | ectopic_pregnancy
        Pregnancy-associated disorders | vaginal_bleeding|pregnancy_loss|gestational_trophoblastic_disease
        Other gynecologic topics | lichen_sclerosus
    """,
    "ent": """
        Basics of ENT | head_and_neck_region|larynx|nose_and_sinuses|oral_cavity
        Neck, pharynx, and larynx | .*pharyn.*|.*laryn.*|adenoid_hypertrophy|airway_.*|bacterial_tracheitis|cervical_lymphadenopathy|congenital_neck_masses|croup|deep_neck_infections|epiglottitis|head_and_neck_carcinomas|ludwig_angina|sore_throat
        Allergic and immune-mediated disorders | allergic_rhinitis
        Nose and sinuses | allergic_rhinitis|choanal_atresia|common_cold|deviated_nasal_septum|epistaxis|facial_fractures|foreign_bodies_in_the_nose|juvenile_nasopharyngeal_angiofibroma|nonallergic_rhinitis|nose_and_sinuses|sinusitis|upper_respiratory_tract_infection
        Salivary glands | diseases_of_the_salivary_glands
        Auditory and vestibular system | @ear
        Other ENT disorders | aphthous_stomatitis|cleft_lip_and_cleft_palate|dental_disorders|jaw_disorders|miscellaneous_ear__nose__and_throat_disorders|oral_cavity_cancer|soft_tissue_injuries_of_the_head_and_neck|tongue_conditions
    """,
    "pediatrics": """
        Basics of pediatrics | pediatrics__history_and_physical_examination|adolescent_health_care
        Neonatology | @neonatal|fever_in_infants_____60_days_of_age
        Hereditary malformations | congenital_.*|craniosynostosis|cleft_lip_and_cleft_palate|esophageal_atresia|neural_tube_defects
        Important genetic syndromes | chromosomal_abnormalities|down_syndrome|overgrowth_syndromes|rare_inherited_syndromes|neurocutaneous_syndromes
        Child development and wellbeing | @development|infant_nutrition_and_breastfeeding|child_maltreatment|immunization_schedule
        Pediatric endocrinology and metabolism | @endocrine|puberty
        Pediatric cardiology | @cardiovascular
        Pediatric ENT and pulmonology | @respiratory|@upper-airway|@ear
        Pediatric gastroenterology | @gastrointestinal|@hepatobiliary
        Pediatric hematology | @hematologic
        Pediatric oncology | @oncology
        Pediatric rheumatology and immunology | @immune
        Pediatric nephrology | @renal
        Pediatric urology | vesicoureteral_reflux|urinary_tract_infections_in_children_and_adolescents|elimination_disorders
        Pediatric gynecology | puberty
        Pediatric orthopedics and trauma | @musculoskeletal
        Pediatric dermatology | @integumentary
        Pediatric neurology | @neurologic
        Pediatric psychiatry | @behavioral
        Pediatric infectious diseases | @infection
        Other pediatric disorders | brief_resolved_unexplained_event|foreign_body_ingestion
    """,
    "cardiology": """
        Basics of cardiology | cardiac_physiology|cardiovascular_examination|heart|vascular_physiology|ecg|cardiac_catheterization
        Clinical problems | chest_pain|palpitations|peripheral_edema
        Ischemic heart disease | acute_coronary_syndrome|.*coronary.*|myocardial_infarction
        Heart failure | .*heart_failure|pulmonary_edema
        Arrhythmias | atrial_fibrillation|atrioventricular_block|.*arrhythmia.*|.*tachycardia|.*bradycardia|long_qt_syndrome|.*premature.*|sinus_node_dysfunction|ventricular_fibrillation|cardiac_implantable_electronic_devices
        Myocardial diseases | .*cardiomyopathy|myocarditis
        Pericardial diseases | pericardi.*
        Valvular heart diseases | aortic_regurgitation|aortic_valve_stenosis|mitral_.*|valvular_.*|infective_endocarditis|acute_rheumatic_fever
        Congenital heart diseases | .*congenital_heart_defects
        Hypertensive disorders | hyperten.*
        Vascular diseases | kawasaki_disease|aortic_dissection|atherosclerotic_cardiovascular_disease|fibromuscular_dysplasia|thoracic_aortic_aneurysm|pulmonary_embolism|pulmonary_hypertension_and_cor_pulmonale
        Cardiac neoplasms | cardiac_myxoma
        Syncope and shock | syncope|cardiac_arrest_and_cardiopulmonary_resuscitation
        Relevant pharmacology | amiodarone|antiarrhythmic_drugs|antiplatelet_agents|beta_blockers|calcium_channel_blockers|cardiac_glycosides|nitrates|statins|second_line_lipid_lowering_agents
    """,
    "respiratory": """
        Basics of pulmonology | airways_and_lungs|arterial_blood_gas_analysis|pulmonary_examination|pulmonary_function_testing|respiratory_physiology
        Clinical problems | cough|dyspnea|hemoptysis|wheezing
        Obstructive lung diseases | .*asthma.*|.*obstructive.*|bronchiectasis|cystic_fibrosis|alpha_1_antitrypsin_deficiency|exercise_induced_bronchoconstriction
        Restrictive lung diseases | asbestos_related_diseases|hypersensitivity_pneumonitis|interstitial_lung_diseases|sarcoidosis|silicosis
        Neoplastic lung diseases | lung_cancer
        Pleural diseases | pleural_effusion|pneumothorax|thoracentesis|traumatic_hemothorax|chest_tube_placement
        Respiratory failure | respiratory_failure_and_arrest|acute_respiratory_distress_syndrome|mechanical_ventilation|oxygen_therapy|airway_management|airway_obstruction
        Pulmonary vascular disorders | nonthrombotic_embolism|pulmonary_embolism|pulmonary_hypertension_and_cor_pulmonale|pulmonary_edema
        Infectious lung diseases | @infection
        Other pulmonologic disorders | airway_malacias|atelectasis|foreign_body_aspiration
        Relevant pharmacology | beta_2_adrenergic_agonists
    """,
    "gastroenterology": """
        Basics of gastroenterology | gastrointestinal_tract|esophagus|stomach|large_intestine|liver|pancreas|gallbladder_and_bile|colonoscopy
        Clinical problems | acute_abdomen|ascites|constipation.*|cyclical_vomiting_syndrome|diarrhea|dyspepsia|dysphagia|fecal_incontinence|gastrointestinal_bleeding|nausea_and_vomiting|jaundice_and_cholestasis|malabsorption
        Diseases of the esophagus | achalasia|esophag.*|gastroesophageal_.*|functional_chest_pain|mallory_weiss_syndrome
        Diseases of the stomach | gastric_.*|gastritis|atrophic_gastritis|diabetic_gastroparesis|hyper.*gastro.*|.*pyloric.*|peptic_ulcer_disease|helicobacter_pylori_infection|nasogastric_tube_placement
        Diseases of the liver | .*hepat.*|.*liver.*|ascites|budd_chiari_syndrome|cirrhosis|hemochromatosis|inherited_hyperbilirubinemia|paracentesis|portal_.*|spontaneous_bacterial_peritonitis|wilson_disease
        Diseases of the gallbladder and biliary tract | .*biliary.*|.*bile.*|.*cholang.*|.*chole.*|sphincter_of_oddi_dysfunction
        Diseases of the pancreas | .*pancrea.*
        Hernias | .*hernia.*
        Relevant pharmacology | proton_pump_inhibitors|antiemetics
        Diseases of the intestine and appendix | acute_appendicitis|.*intestinal.*|.*bowel.*|.*colit.*|.*colorectal.*|.*gastroenteritis.*|.*diverticul.*|.*volvulus.*
    """,
    "nephrology": """
        Basics of nephrology | diagnostic_evaluation_of_the_kidney_and_urinary_tract|kidneys|overview_of_the_urinary_tract|physiology_of_the_kidney
        Renal failure | acute_kidney_injury|chronic_kidney_disease|hepatorenal_syndrome|renal_replacement_therapy|arteriovenous_fistula
        Glomerular diseases | alport_syndrome|diabetic_kidney_disease|glomerular_.*|hematuria|iga_nephropathy|nephritic_syndrome|nephrotic_syndrome|.*glomerulonephritis|proteinuria|thin_basement_membrane_nephropathy
        Tubulointerstitial diseases | tubulointerstitial_diseases|renal_tubular_disorders
        Renal cystic diseases, stones, and obstruction | .*cyst.*kidney.*|renal_cysts|nephrolithiasis|urinary_tract_obstruction|congenital_anomalies_of_the_kidneys|vesicoureteral_reflux
        Renovascular disease | renal_artery_stenosis|cholesterol_embolization_syndrome
        Infectious kidney diseases | @infection
        Fluids, electrolytes, and acid-base disorders | acid_base_disorders|arginine_vasopressin_disorders|electrolyte_repletion|hy(?:per|po)(?:kalemia|natremia|magnesemia|phosphatemia)|peripheral_edema
        Relevant pharmacology | diuretics|renin_angiotensin_aldosterone_system_inhibitors
        Other nephrologic disorders | hemolytic_uremic_syndrome|renal_cell_carcinoma
    """,
    "endocrinology": """
        Basics of endocrinology and metabolism | general_endocrinology|androgens|female_sex_hormones|puberty|differences__disorders__of_sex_development
        Thyroid and parathyroid gland disorders | .*thyroid.*|goiter|graves_disease
        Hypothalamus and pituitary gland disorders | acromegaly|arginine_vasopressin_disorders|.*pituitar.*|.*hypothalam.*|hyperprolactinemia|syndrome_of_inappropriate_antidiuretic_hormone_secretion|.*hypogonadism
        Adrenal glands disorders | adrenal_.*|congenital_adrenal_hyperplasia|cushing_syndrome|pheochromocytoma|primary_hyperaldosteronism
        Disorders of glucose metabolism | .*diabet.*|.*glycem.*|insulin|insulinoma
        Bone and mineral disorders | .*calcemia|.*parathyroid.*|osteomalacia_and_rickets|osteoporosis|vitamin_d_deficiency
        Lipid disorders | lipid_disorders|metabolic_syndrome|overweight_and_obesity
        Neoplastic endocrine diseases | .*cancer|.*neoplasms|insulinoma|pituitary_adenoma|pheochromocytoma
        Multiple endocrine neoplasia | multiple_endocrine_neoplasia
        Relevant pharmacology | .*_drugs|glucocorticoids|insulin|diabetes_medications
    """,
    "ophthalmology": """
        Basics of ophthalmology | examination_of_the_eye|refractive_errors
        Ocular emergencies | eye_pain_and_red_eye|traumatic_eye_injuries|retinal_detachment|retinal_vessel_occlusion|endophthalmitis
        Orbit and extraocular muscles | orbit.*|ocular_motility_.*|cranial_nerve_palsies
        Eyelid and lacrimal apparatus | .*eyelid.*|.*lacrimal.*
        Conjunctiva, sclera, and cornea | .*conjunctiv.*|.*scleritis.*|corneal_disorders|keratitis
        Uvea and pupil | diseases_of_the_uvea|physiology_and_abnormalities_of_the_pupil|horner_syndrome
        Lens and vitreous body | cataract|diseases_of_the_vitreous_body
        Retina and vision | .*retin.*|age_related_macular_degeneration|disorders_of_the_visual_pathway|glaucoma
    """,
    "dermatology": """
        Basics of dermatology | principles_of_dermatology|skin_and_skin_appendage|rash|pruritus|dermatological_conditions_in_skin_of_color
        Congenital disorders | ichthyosis
        Infectious diseases | @infection|cutaneous_warts|folliculitis|molluscum_contagiosum|pityriasis_versicolor|bedbugs
        Allergic and immune-mediated disorders | @immune|allergic_contact_dermatitis|atopic_dermatitis|drug_.*|urticaria|stevens_johnson_syndrome
        Metabolic and nutritional disorders | acanthosis_nigricans
        Neoplastic disorders | @oncology|nevus|precancerous_skin_lesions
        Idiopathic disorders | lichen_planus|pityriasis_rosea|psoriasis|rosacea|pyoderma_gangrenosum
        Localized disorders | acne_vulgaris|alopecia|decubitus_ulcers|hidradenitis_suppurativa|hypertrophic_scars_and_keloids|.*dermatitis|lichen_sclerosus
        Other dermatologic disorders | erythema_nodosum|hyperpigmentation_disorders|occupational_skin_diseases|photodermatoses|sunburn
    """,
    "urology": """
        Basics of urology | diagnostic_investigations_and_procedures_in_urology|male_reproductive_organs|overview_of_the_urinary_tract|male_circumcision|transurethral_catheterization
        Urologic emergencies | genitourinary_trauma|penile_fracture|priapism|testicular_torsion|urinary_retention
        Congenital defects and malformations | abnormalities_of_the_male_urethra_and_webbed_penis|vesicoureteral_reflux
        Infectious diseases | @infection|epididymitis|perinephric_abscess|prostatitis|urethritis
        Andrology | @male-reproductive
        Neoplastic disorders | @oncology
        Urine retention and incontinence | .*urinary_incontinence|urinary_retention|urinary_tract_obstruction
        Other urologic conditions | dysuria|hematuria|interstitial_cystitis|nephrolithiasis
    """,
    "rheumatology": """
        Basics of rheumatology | autoantibodies_in_rheumatic_diseases|polyarthritis_and_oligoarthritis
        Connective tissue diseases | .*connective_tissue.*|ehlers_danlos_syndrome_and_marfan_syndrome|sjogren_syndrome|systemic_.*|raynaud_phenomenon|antiphospholipid_syndrome|igg4_related_disease
        Joint diseases | .*arthritis.*|.*spondyl.*|.*deposition_disease.*|gout_and_hyperuricemia|relapsing_polychondritis
        Myopathies and pain syndromes | .*myopath.*|fibromyalgia|polymyalgia_rheumatica
        Vasculitis | .*vasculiti.*|.*arteriti.*|.*polyangiitis|behcet_disease|polyarteritis_nodosa|erythema_nodosum
        Other rheumatologic disorders | adult_onset_still_disease|amyloidosis|pyoderma_gangrenosum|sarcoidosis
    """,
    "immunology": """
        Basics of immunology | .*immune_system|cytokines_and_eicosanoids|local_inflammatory_responses
        Hypersensitivity reactions | .*allerg.*|.*hypersensitivity.*|anaphylaxis|angioedema|mastocytosis|serum_sickness|urticaria
        Immunodeficiency | congenital_immunodeficiency_disorders
        Transplantation | transplantation|immunosuppressants
        Relevant pharmacology | antihistamines|immunosuppressants
    """,
    "hematology-oncology": """
        Basics of hematology and oncology | basics_of_hematology|general_oncology|erythrocyte_morphology_and_hemoglobin|principles_of_cancer_care|tumor_markers
        Red blood cell disorders | hemolytic_disease_of_the_fetus_and_newborn|.*anemia.*|acute_chest_syndrome|folate_deficiency|.*dehydrogenase_deficiency|hereditary_spherocytosis|paroxysmal_nocturnal_hemoglobinuria|polycythemia_vera|sickle_cell_disease|thalassemia|vitamin_b12_deficiency
        Platelet and coagulation disorders | .*coagulat.*|.*thrombo.*|.*platelet.*|antiphospholipid_syndrome|hemophilia|hypercoagulable_states|hemostasis_and_bleeding_disorders|von_willebrand_disease|hemolytic_uremic_syndrome
        White blood cell and bone marrow disorders | .*leuk.*|.*lymphoma.*|.*myelo.*|multiple_myeloma|neutropenic_fever|pancytopenia
        Other hemato-oncologic conditions | head_and_neck_carcinomas|@oncology|amyloidosis|asplenia|.*lymph.*|mastocytosis|splenomegaly
        Relevant pharmacology and treatment options | chemotherapeutic_agents|.*anticoagul.*|transfusion.*|complications_of_cancer_therapy|radiation_therapy
    """,
    "infectious-diseases": """
        Basics of infectious diseases | bacteria_overview|general_.*|overview_of_antibiotic_therapy|infection_prevention_and_control|vaccination
        Infections of the pharynx and respiratory tract | @upper-airway|@respiratory|diphtheria|pertussis|influenza|tuberculosis|.*pneumonia|nocardiosis
        Infections of the central nervous system | @neurologic|botulism|.*encephalitis|meningitis|poliomyelitis|rabies|tetanus
        Infections of the cardiovascular system | infective_endocarditis|bacteremia|intravascular_catheter_related_bloodstream_infections|chagas_disease
        Infections of the gastrointestinal tract | @gastrointestinal|@hepatobiliary|norovirus_infection|rotavirus_infection|typhoid_and_paratyphoid_fever
        Infections of the genitourinary tract | @renal|pelvic_inflammatory_disease
        Sexually transmitted diseases | sexually_transmitted_infections|anogenital_warts|chancroid|chlamydia_infections|gonorrhea|granuloma_inguinale|herpes_simplex_virus_infections|human_papillomavirus_infection|syphilis|urethritis
        Wound, soft tissue, bone, and joint infections | @musculoskeletal|@integumentary|animal_bites|gas_gangrene|psoas_abscess
        Opportunistic infections | human_immunodeficiency_virus_infection|hiv_associated_conditions|pneumocystis_pneumonia|cytomegalovirus_infection|toxoplasmosis|mycobacterium_avium_complex_infection
        Zoonoses and vector-borne diseases | zoonotic_diseases|.*borne_diseases|anthrax|brucellosis|cat_scratch_disease|dengue|leptospirosis|lyme_disease|malaria|q_fever|rabies|typhus|yellow_fever|zika_virus_infection
        Fungal infections | aspergillosis|candidiasis|dermatophyte_infections|overview_of_fungal_infections
        Parasitic infections | african_trypanosomiasis|amebiasis|chagas_disease|echinococcosis|giardiasis|helminth_infections|leishmaniasis|malaria|schistosomiasis|strongyloidiasis|toxoplasmosis
        Fever and sepsis | fever_of_unknown_origin|sepsis|bacteremia|toxic_shock_syndrome
        Relevant pharmacology | antifungals|antiviral_agents|overview_of_antibiotic_therapy
        Other infectious diseases |
    """,
}

RULES.update({
    "neurology": """
        Basics of neurology | lumbar_puncture|resting_potentials_and_action_potentials|autonomic_nervous_system|brainstem|cerebellum|cerebrovascular_system|diencephalon|neurological_examination|nerve_tissue.*|spinal_cord_tracts_and_reflexes|the_cerebral_cortex.*|the_somatosensory_system
        Headaches and facial pain | .*headache.*|migraine|trigeminal_neuralgia
        Seizure disorders | .*seizures.*|.*epilepsy.*
        Neoplastic disorders | @oncology|acoustic_neuroma|brain_tumors
        Infectious diseases | @infection|creutzfeldt_jakob_disease|progressive_multifocal_leukoencephalopathy
        Vertigo | .*vertigo|vestibular_neuritis
        Disorders of consciousness | altered_mental_status_and_coma|delirium|locked_in_syndrome
        Sleep-wake disorders | narcolepsy|sleep_and_sleep_disorders|restless_legs_syndrome
        Neurocognitive disorders | .*dementia|major_neurocognitive_disorder|alzheimer_disease|transient_global_amnesia
        Vascular disorders and trauma | secondary_brain_injury_and_neuroprotective_measures|.*stroke|.*hemorrhage|.*hematoma|.*traumatic_brain_injury|cerebral_venous_thrombosis|dissection_.*|transient_ischemic_attack|wallenberg_syndrome|posterior_reversible_encephalopathy_syndrome
        Spinal cord disorders | .*spinal.*|syringomyelia|cervical_myelopathy|vertebral_injuries
        Movement disorders | cerebellar_syndromes|dystonia|.*parkinson.*|huntington_disease|torticollis|tremor|friedreich_ataxia
        Neuromuscular disorders | amyotrophic_lateral_sclerosis|idiopathic_inflammatory_myopathies|myasthenia_gravis|myotonic_syndromes|progressive_muscular_dystrophies|weakness_and_paralysis
        Peripheral nerve disorders | complex_regional_pain_syndrome|.*neuropath.*|carpal_tunnel_syndrome|cranial_nerve_palsies|facial_nerve_palsy|guillain_barre___syndrome|horner_syndrome|peripheral_nerve_injuries|sciatica|tarsal_tunnel_syndrome|ulnar_nerve_entrapment
        Toxic and metabolic disorders | wernicke_encephalopathy_and_korsakoff_syndrome
        Developmental disorders, malformations, and structural disorders | elevated_intracranial_pressure_and_brain_herniation|idiopathic_intracranial_hypertension|cerebral_palsy|craniovertebral_junction_anomalies|hydrocephalus|neural_tube_defects|neurocutaneous_syndromes|skull_base_syndromes
        Inherited disorders | friedreich_ataxia|huntington_disease|neurocutaneous_syndromes|spinal_muscular_atrophy
        Demyelinating and other neurologic disorders | multiple_sclerosis|disorders_of_the_visual_pathway|rare_neurological_diseases
        Relevant pharmacology | anticonvulsant_drugs|medication_for_parkinson_disease
    """,
    "psychiatry": """
        Basics of psychiatry | mental_status_examination
        Childhood and neurodevelopmental disorders | attention_deficit_hyperactivity_disorder|autism_spectrum_disorder|elimination_disorders|neurodevelopmental_disorders|tic_disorders
        Disruptive, impulse-control, and conduct disorders | impulse_and_conduct_disorders
        Sexual medicine | gender_dysphoria|sexual_.*|sexuality_and_sexual_medicine
        Eating disorders | anorexia_nervosa|binge_eating_disorder|bulimia_nervosa|overview_of_eating_disorders|pica
        Personality disorders | personality_disorders
        Psychotic disorders | approach_to_psychosis|schizophrenia
        Sleep-wake disorders | sleep_and_sleep_disorders
        Mood disorders | bipolar_disorder|.*depressive_disorder.*|electroconvulsive_therapy|suicide
        Anxiety disorders | anxiety_disorders|obsessive_compulsive_disorder
        Dissociative disorders | dissociative_disorders
        Trauma- and stressor-related disorders | acute_and_posttraumatic_stress_disorders|trauma__and_stressor_related_disorders|intimate_partner_violence|sexual_violence
        Somatic symptom and related disorders | somatic_symptom_and_related_disorders
        Neurocognitive disorders | delirium|major_neurocognitive_disorder|wernicke_encephalopathy_and_korsakoff_syndrome
        Substance-related and addictive disorders | .*alcohol.*|cannabis_induced_disorders|opioid_use_disorder|opioid_withdrawal|stimulant_intoxication_and_withdrawal|substance_related_and_addictive_disorders|tobacco_product_use_and_smoking_cessation
        Psychology, ethics, and counseling | grief_and_end_of_life_counseling|psychotherapy_and_defense_mechanisms
        Relevant pharmacology | antidepressants|antipsychotics|lithium|neuroleptic_malignant_syndrome|psychiatric_drug_poisoning|serotonin_syndrome
        Other disorders of psychiatry |
    """,
    "surgery": """
        Preoperative and postoperative care | preoperative_management|postoperative_management|acute_pain_management
        Basics of surgery | abscess_incision_and_drainage|wound_.*|abdominal_cavity|thoracic_cavity
        Trauma and orthopedic surgery | blunt_trauma|penetrating_trauma|burns|.*fracture.*|.*injur.*|management_of_trauma_patients|retroperitoneal_hematoma|genitourinary_trauma
        Abdominal surgery | pilonidal_disease|@gastrointestinal|@hepatobiliary|.*hernia.*|acute_abdomen|splenic_injuries|fistulas|hemorrhoids
        Cardiothoracic surgery | chest_.*|coronary_artery_bypass_grafting|mediastinal_mass|thoracic_.*|traumatic_hemothorax|.*diaphragmatic_hernias
        Vascular surgery | @cardiovascular|lymphedema|diabetic_foot
        Neurosurgery | cervical_spine_injuries|skull_fractures
        Head and neck surgery | @head-neck|head_and_neck_carcinomas
        Endocrine surgery | thyroid_surgery
        Urologic surgery | @renal
        Plastic and hand surgery | animal_bites|soft_tissue_sarcoma|finger_and_toe_infections|burns
        Transplant surgery | transplantation
        Pediatric surgery | congenital_diaphragmatic_hernias|congenital_visceral_malformations|intussusception
        Breast surgery | @breast
    """,
    "orthopedics": """
        Basics of orthopedic surgery | .*examination|.*osteopathy|bone_tissue|cartilage|.*principles_of_fractures|conservative_treatment_of_fractures|collection_of_orthopedic_conditions
        Fractures and trauma | .*fracture.*|.*dislocation|.*injur.*|acute_compartment_syndrome|.*_rupture|shoulder_reduction
        Shoulder and upper limb | .*shoulder.*|.*elbow.*|forearm.*|.*wrist.*|.*hand.*|humerus_fracture|.*radius_fractures|clavicle_fracture|.*carpal.*|.*finger.*|dupuytren_contracture|.*epicondyl.*|.*metacarpal.*|.*radial.*|scaphoid_fracture|.*upper_extremity.*|.*upper_limbs
        Hip and lower limb | neurovasculature_of_the_lower_limbs|.*hip.*|.*femoral.*|.*knee.*|.*leg.*|.*lower_extremit.*|.*foot.*|.*ankle.*|.*patell.*|.*meniscus.*|.*popliteal.*|.*calcaneal.*|.*talus.*|.*tibial.*|.*tarsal.*|morton_neuroma|pes_planus|plantar_fasciitis|slipped_capital_femoral_epiphysis
        Spine and back | .*spinal.*|.*spine.*|.*lumbar.*|.*cervical.*|.*vertebral.*|.*sacral.*|back_pain|neck_pain|neck_sprain|sciatica|idiopathic_scoliosis|degenerative_disk_disease|spondylolisthesis
        Pediatric orthopedics | .*pediatric.*|developmental_dysplasia_of_the_hip|osgood_schlatter_disease|foot_deformities|growing_pains|legg_calve___perthes_disease|radial_head_subluxation|skeletal_dysplasias|slipped_capital_femoral_epiphysis|transient_synovitis
        Joint and soft tissue disorders | costochondritis|osteochondritis_dissecans|thoracic_outlet_syndrome|.*arthritis.*|.*tendino.*|.*tendon.*|.*bursitis|.*necrosis.*|.*synovitis|.*chondro.*|.*deposition_disease.*|sports_injuries|arthrocentesis_and_intraarticular_injection
        Bone and joint infections | @infection|osteomyelitis
        Bone tumors and metabolic bone disorders | @oncology|paget_disease_of_bone
        Osteopathic techniques | strain_counterstrain
    """,
    "emergency": """
        Resuscitation | dehydration_and_hypovolemia|airway_.*|cardiac_arrest_and_cardiopulmonary_resuscitation|.*resuscitation|shock|anaphylaxis|respiratory_failure_and_arrest|mechanical_ventilation|oxygen_therapy
        Emergency department practice | emergency_department_administration
        Diagnostics | arterial_blood_gas_analysis|point_of_care_ultrasound
        Treatment approaches and procedures | .*access|chest_tube_placement|cricothyrotomy|intravenous_fluid_therapy|procedural_sedation_and_analgesia|shoulder_reduction|wound_.*|acute_pain_management
        Trauma | .*trauma.*|.*fracture.*|burns|rhabdomyolysis_and_crush_syndrome
        Neurologic disorders | @neurologic
        Psychiatric disorders | @behavioral
        Head and neck disorders | @head-neck|@upper-airway
        Respiratory disorders | @respiratory
        Cardiovascular disorders | @cardiovascular
        Gastrointestinal disorders | @gastrointestinal|@hepatobiliary
        Hematologic and oncologic disorders | @hematologic|@oncology
        Renal and genitourinary disorders | testicular_torsion|@renal
        Gynecologic and obstetric disorders | @female-reproductive|@maternal-fetal
        Musculoskeletal and rheumatic disorders | @musculoskeletal
        Endocrine and metabolic disorders | @endocrine
        Dermatologic disorders | @integumentary
        Infectious diseases | @infection|fever
        Toxicologic disorders | .*poison.*|.*toxic.*|.*overdose.*|.*intoxication.*|.*withdrawal.*|methemoglobinemia|neuroleptic_malignant_syndrome|serotonin_syndrome|irritants_and_asphyxiants
        Environmental disorders | drowning|envenomation|heat_related_illnesses|hypothermia_and_frostbite|radiation_injury
    """,
    "anesthesiology": """
        Drugs | .*anesthetics|local_anesthetic_agents|opioids|.*analgesics|antiemetics|skeletal_muscle_relaxants
        Airway and anesthesia techniques | airway_management|local_anesthesia|regional_anesthesia|procedural_sedation_and_analgesia
        Perioperative care | .*operative_management|malignant_hyperthermia
        Pain management | .*pain.*
    """,
    "preventive": """
        Basics of family medicine | family_planning|medical_history|preventive_medicine|adult_health_maintenance|managing_chronic_conditions
        General medicine | laboratory_medicine|principles_of_transgender_health_care|fever.*|malaise_and_fatigue|tobacco_product_use_and_smoking_cessation|dehydration_and_hypovolemia|unintentional_weight_loss_and_malnutrition_in_adults
        Geriatric care | aging_changes|introduction_to_geriatrics|older_adult_abuse|overview_of_palliative_medicine|goals_of_care|grief_and_end_of_life_counseling|death
        Pediatric care | adolescent_health_care|immunization_schedule|well_child_visits
        Infectious diseases | @infection|vaccination|travel_medicine
        Epidemiology and biostatistics | epidemiology|interpreting_medical_evidence|statistical_analysis_of_data|important_risk_factors_for_medical_conditions|population_health
        Legal medicine and professionalism | .*ethic.*|.*communication.*|.*consent.*|.*professional.*|human_trafficking|intimate_partner_violence|patient_safety
        Health care systems and practice | health_care_system|.*clerkship.*|daily_life_of_the_intern|life_outside_of_the_hospital|navigating_stressful_situations_in_residency|quality_improvement|emergency_department_administration
        Environmental and occupational health | environmental_pathology|migrant_and_refugee_health|military_medicine|work_related_conditions
    """,
    "basic-sciences": """
        Anatomy and physiology | physiology_of_the_kidney|general_endocrinology|resting_potentials_and_action_potentials|.*physiology|.*reflex.*|.*neurovasculature.*|.*reproductive_organs|abdominal_cavity|adrenal_gland|airways_and_lungs|autonomic_nervous_system|brainstem|cerebellum|cerebrovascular_system|chest_wall|diencephalon|esophagus|gallbladder_and_bile|gastrointestinal_tract|head_and_neck_region|heart|kidneys|large_intestine|larynx|liver|lymphatic_system|nose_and_sinuses|oral_cavity|pancreas|skull|spleen|stomach|the_breasts|the_menstrual_cycle|the_placenta__umbilical_cord__and_amniotic_sac|the_somatosensory_system|the_cerebral_cortex.*|thoracic_cavity|thyroid_gland_and_parathyroid_glands|forearm__wrist__and_hand|pelvis_and_hip_joint|shoulder_and_axilla|the_leg__ankle__and_foot|thigh__knee__and_popliteal_fossa|upper_arm_and_elbow
        Biochemistry and molecular biology | lysosomal_storage_diseases|.*metabolism|.*synthesis|.*carbohydrates|.*phosphorylation|amino_acids|citric_acid_cycle|dna_replication_and_repair|enzymes_and_biocatalysis|gene_expression_and_transcription|glycolysis_and_gluconeogenesis|nucleotides__dna__and_rna|porphyrias|proteins_and_peptides|purines_and_pyrimidines|signal_transduction
        Cell biology and histology | basics_of_hematology|erythrocyte_morphology_and_hemoglobin|adipose_tissue|bone_tissue|cartilage|connective_tissue|general_histology|muscle_tissue|nerve_tissue.*|skin_and_skin_appendage|the_cell.*
        Embryology and genetics | basics_of_.*genetics|basics_of_embryology|embryogenesis|development_of_the_reproductive_system|rare_inherited_syndromes
        Immunology and microbiology | @infection|@immune
        Pathology and diagnostic methods | cellular_changes_and_adaptive_responses|general_oncology|laboratory_methods|magnetic_resonance_imaging|pathology_techniques|ultrasound|wound_healing
        Pharmacology | beta_2_adrenergic_agonists|drug_overview|.*_agents|.*_blockers|.*_drugs|.*_inhibitors|.*anesthetics|.*pharmacology|amiodarone|anti.*|androgens|bisphosphonates|cardiac_glycosides|chloroquine_and_hydroxychloroquine|diabetes_medications|diuretics|female_sex_hormones|glucocorticoids|insulin|lithium|medication_for_parkinson_disease|muscarinic_antagonists|nitrates|non_opioid_analgesics|opioids|oral_anticoagulants|parenteral_anticoagulation|parasympathomimetic_drugs|radiation_therapy|skeletal_muscle_relaxants|statins|sympatholytic_drugs|sympathomimetic_drugs
        Nutrition | principles_of_nutrition|trace_elements|vitamins
        Osteopathic medicine | .*osteopath.*|chapman_reflex_points|lymphatic_techniques
    """,
})

FALLBACKS = {
    "dermatology": "Other dermatologic disorders",
    "endocrinology": "Other endocrine and metabolic disorders",
    "ent": "Other ENT disorders",
    "gastroenterology": "Diseases of the intestine and appendix",
    "infectious-diseases": "Other infectious diseases",
    "nephrology": "Other nephrologic disorders",
    "pediatrics": "Other pediatric disorders",
    "psychiatry": "Other disorders of psychiatry",
    "respiratory": "Other pulmonologic disorders",
    "rheumatology": "Other rheumatologic disorders",
    "urology": "Other urologic conditions",
}


def categories_for(subject, topic_ids, tags):
    rules = []
    for row in RULES[subject].strip().splitlines():
        title, _, expression = row.strip().partition(" |")
        terms = expression.strip().split("|") if expression.strip() else []
        # The separator also appears inside regex alternatives. Keep regex
        # fragments together and handle system selectors separately.
        system_ids = {term[1:] for term in terms if term.startswith("@")}
        pattern = "|".join(term for term in terms if not term.startswith("@"))
        rules.append((title, system_ids, re.compile(pattern) if pattern else None))

    groups = {title: [] for title, _, _ in rules}
    fallback = FALLBACKS.get(subject, "Other topics")
    for topic in topic_ids:
        matches = [
            title for title, systems, pattern in rules
            if systems.intersection(tags[topic]) or (pattern and pattern.fullmatch(topic))
        ]
        for title in matches or [fallback]:
            groups.setdefault(title, []).append(topic)
    return [{"title": title, "topics": topics} for title, topics in groups.items() if topics]


def main():
    taxonomy = json.loads((DIST / "taxonomy.json").read_text(encoding="utf-8"))
    categories = {
        subject: categories_for(subject, topic_ids, taxonomy["topics"])
        for subject, topic_ids in taxonomy["subjects"].items()
    }
    for subject, groups in categories.items():
        assert set(taxonomy["subjects"][subject]) == {topic for group in groups for topic in group["topics"]}
    (DIST / "categories.json").write_text(json.dumps(categories, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{sum(map(len, categories.values()))} populated categories across {len(categories)} subjects")


if __name__ == "__main__":
    main()
