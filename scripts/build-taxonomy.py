#!/usr/bin/env python3
"""Build the browse index from the question bank without changing saved references."""
import gzip
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

DIST = Path(__file__).resolve().parents[1] / "dist"
SYSTEMS = {
    "cardiovascular": "Cardiovascular",
    "respiratory": "Respiratory",
    "gastrointestinal": "Gastrointestinal",
    "hepatobiliary": "Hepatobiliary & Pancreatic",
    "renal": "Renal & Urinary",
    "endocrine": "Endocrine & Metabolic",
    "neurologic": "Neurologic",
    "musculoskeletal": "Musculoskeletal",
    "integumentary": "Skin & Soft Tissue",
    "hematologic": "Hematologic & Lymphatic",
    "immune": "Immune & Inflammatory",
    "eye": "Eye & Vision",
    "ear": "Ear, Hearing & Vestibular",
    "upper-airway": "Nose, Sinus & Upper Airway",
    "head-neck": "Oral Cavity, Head & Neck",
    "female-reproductive": "Female Reproductive",
    "male-reproductive": "Male Reproductive",
    "breast": "Breast",
    "maternal-fetal": "Pregnancy, Labor & Postpartum",
    "neonatal": "Newborn & Perinatal",
    "development": "Growth & Development",
    "behavioral": "Mental & Behavioral Health",
    "infection": "Infectious & Microbiology",
    "oncology": "Neoplasia & Cancer Care",
    "acute-care": "Resuscitation, Trauma & Toxicology",
    "perioperative": "Perioperative Care & Pain",
    "population": "Prevention, Ethics & Population Health",
    "foundations": "Foundational & Multisystem Medicine",
}

# A specialty can cover one organ system, several organ systems, or a clinical context.
# Only single-system specialties and clearly defined cross-cutting specialties seed tags.
SUBJECT_SYSTEMS = {
    "ophthalmology": "eye", "dermatology": "integumentary",
    "cardiology": "cardiovascular", "respiratory": "respiratory",
    "endocrinology": "endocrine", "nephrology": "renal",
    "neurology": "neurologic", "orthopedics": "musculoskeletal",
    "obstetrics": "maternal-fetal", "psychiatry": "behavioral",
    "immunology": "immune", "infectious-diseases": "infection",
}

# Explicit topic groups extend the specialty index to related systems. A topic
# may appear in any number of these lists.
TOPIC_GROUPS = {
    "cardiovascular": """
        abdominal_aortic_aneurysm acute_limb_ischemia aneurysm angiodysplasia central_venous_access
        arterial_access arteriovenous_fistula carotid_artery_stenosis chagas_disease
        cholesterol_embolization_syndrome chronic_venous_disease deep_vein_thrombosis
        dissection_of_the_carotid_and_the_vertebral_arteries envenomation giant_cell_arteritis
        kawasaki_disease lipid_disorders peripheral_arterial_disease pulmonary_embolism
        pulmonary_hypertension_and_cor_pulmonale raynaud_phenomenon renal_artery_stenosis
        retinal_vessel_occlusion subclavian_steal_syndrome takayasu_arteritis
        thoracic_outlet_syndrome thromboangiitis_obliterans hypertensive_pregnancy_disorders peripheral_venous_access vascular_access
        cardiovascular_drug_poisoning shock
    """,
    "respiratory": """
        acute_chest_syndrome amiodarone chest_wall cricothyrotomy croup covid_19__coronavirus_disease_2019_
        drowning influenza acquired_diaphragmatic_hernias congenital_diaphragmatic_hernias laryngitis
        legionnaires__disease mediastinal_mass neonatal_respiratory_distress_syndrome
        pertussis pulmonary_edema thoracic_cavity tuberculosis upper_respiratory_tract_infection
    """,
    "hepatobiliary": """
        acute_cholangitis acute_cholecystitis acute_liver_failure acute_pancreatitis
        alcohol_associated_hepatitis alcohol_associated_liver_disease alpha_1_antitrypsin_deficiency
        ascites autoimmune_hepatitis benign_liver_tumors_and_hepatic_cysts biliary_cancer
        budd_chiari_syndrome cholecystectomy choledocholithiasis cholelithiasis chronic_pancreatitis
        cirrhosis drug_induced_liver_injury esophageal_varices gallbladder_and_bile
        hemochromatosis hepatic_encephalopathy hepatitis_a hepatitis_b hepatitis_c
        hepatocellular_carcinoma hepatorenal_syndrome inherited_hyperbilirubinemia
        ischemic_hepatitis jaundice_and_cholestasis liver metabolic_dysfunction_associated_steatotic_liver_disease
        neonatal_jaundice overview_of_viral_hepatitides pancreas pancreatic_and_hepatic_surgery
        pancreatic_cancer pancreatic_neuroendocrine_tumors paracentesis portal_hypertension
        portal_vein_thrombosis pregnancy_associated_liver_diseases primary_biliary_cholangitis
        primary_sclerosing_cholangitis pyogenic_liver_abscess sphincter_of_oddi_dysfunction
        spontaneous_bacterial_peritonitis wilson_disease
    """,
    "gastrointestinal": """
        abdominal_cavity abdominal_compartment_syndrome abdominal_hernias acquired_tracheoesophageal_fistula
        acute_abdomen acute_appendicitis anal_cancer antiemetics anorexia_nervosa
        bowel_surgery carcinoid_syndrome congenital_visceral_malformations
        diarrheagenic_e__coli elimination_disorders femoral_hernia foreign_body_ingestion gastrinoma
        hemorrhoids infant_nutrition_and_breastfeeding intraabdominal_abscesses
        necrotizing_enterocolitis norovirus_infection protein_energy_malnutrition rotavirus_infection
        specialized_nutrition_support strongyloidiasis typhoid_and_paratyphoid_fever lynch_syndrome
    """,
    "renal": """
        diabetic_kidney_disease electrolyte_repletion
        genitourinary_trauma interstitial_cystitis nephroblastoma overactive_bladder_and_urgency_urinary_incontinence
        perinephric_abscess renal_cell_carcinoma retroperitoneal_fibrosis
        stress_urinary_incontinence transurethral_catheterization urethritis urinary_incontinence
        urinary_retention urinary_tract_cancer vesicoureteral_reflux
    """,
    "endocrine": """
        acanthosis_nigricans congenital_adrenal_hyperplasia diabetes_mellitus_in_pregnancy
        diabetic_gastroparesis diabetic_kidney_disease diabetic_retinopathy female_sex_hormones
        gastrinoma hyperglycemic_crises inborn_errors_of_carbohydrate_metabolism
        inborn_errors_of_metabolism lysosomal_storage_diseases male_hypogonadism
        osteomalacia_and_rickets pancreatic_neuroendocrine_tumors porphyrias
        protein_energy_malnutrition statins second_line_lipid_lowering_agents
        short_stature tall_stature unintentional_weight_loss_and_malnutrition_in_adults
    """,
    "neurologic": """
        autism_spectrum_disorder botulism cerebral_palsy complex_regional_pain_syndrome
        delirium disorders_of_the_visual_pathway horner_syndrome japanese_encephalitis
        neural_tube_defects perinatal_asphyxia_and_hypoxic_ischemic_encephalopathy
        poliomyelitis rabies resting_potentials_and_action_potentials tetanus tic_disorders
        vertigo wernicke_encephalopathy_and_korsakoff_syndrome
    """,
    "musculoskeletal": """
        bisphosphonates muscle_tissue skull skull_fractures rhabdomyolysis_and_crush_syndrome ehlers_danlos_syndrome_and_marfan_syndrome fibromyalgia
        hyperparathyroidism idiopathic_inflammatory_myopathies juvenile_idiopathic_arthritis
        osteomalacia_and_rickets osteomyelitis osteoporosis skeletal_muscle_relaxants
        skeletal_dysplasias soft_tissue_sarcoma spinal_muscular_atrophy
    """,
    "integumentary": """
        abscess_incision_and_drainage bacillary_angiomatosis burns chickenpox cutaneous_warts
        diabetic_foot drug_hypersensitivity_reactions finger_and_toe_infections gas_gangrene
        human_papillomavirus_infection infectious_rashes_in_childhood leprosy mpox pilonidal_disease
        rubella scarlet_fever shingles wound_closure_techniques wound_healing wound_treatment
    """,
    "hematologic": """
        acute_chest_syndrome asplenia antiphospholipid_syndrome anticoagulant_reversal
        antiplatelet_agents chronic_lymphocytic_leukemia
        hemolytic_disease_of_the_fetus_and_newborn hemolytic_uremic_syndrome
        lymphatic_system lymphatic_techniques mastocytosis methemoglobinemia neutropenic_fever
        parvovirus_b19_infections splenic_injuries spleen vitamin_k_deficiency_bleeding_of_the_newborn
    """,
    "immune": """
        allergic_contact_dermatitis asthma atopic_dermatitis autoimmune_blistering_diseases
        autoimmune_hepatitis autoimmune_hemolytic_anemia celiac_disease
        congenital_immunodeficiency_disorders cutaneous_small_vessel_vasculitis
        drug_reaction_with_eosinophilia_and_systemic_symptoms erythema_multiforme
        granulomatosis_with_polyangiitis graves_disease guillain_barre___syndrome
        hashimoto_thyroiditis human_immunodeficiency_virus_infection hypersensitivity_pneumonitis
        immune_thrombocytopenia crohn_disease ulcerative_colitis multiple_sclerosis myasthenia_gravis
        noninfectious_conjunctivitis poststreptococcal_glomerulonephritis sarcoidosis
        stevens_johnson_syndrome transplantation vitiligo
    """,
    "eye": "neonatal_conjunctivitis retinoblastoma",
    "ear": """
        acoustic_neuroma acute_otitis_media benign_paroxysmal_positional_vertigo
        cerumen_impaction cholesteatoma chronic_suppurative_otitis_media ear_injuries
        foreign_bodies_in_the_ear glomus_tumors hearing_loss malignant_otitis_externa
        mastoiditis meniere_disease otitis_externa otitis_media_with_effusion
        otosclerosis tinnitus vertigo vestibular_neuritis
    """,
    "upper-airway": """
        acute_tonsillitis_and_pharyngitis adenoid_hypertrophy airway_malacias airway_management
        airway_obstruction allergic_rhinitis bacterial_tracheitis benign_laryngeal_lesions
        choanal_atresia common_cold cricothyrotomy croup deviated_nasal_septum diphtheria
        epiglottitis epistaxis foreign_bodies_in_the_nose juvenile_nasopharyngeal_angiofibroma
        laryngeal_carcinoma laryngitis larynx nonallergic_rhinitis nose_and_sinuses
        obstructive_sleep_apnea pharyngeal_cancer sinusitis sore_throat upper_respiratory_tract_infection
    """,
    "head-neck": """
        aphthous_stomatitis cervical_lymphadenopathy cleft_lip_and_cleft_palate
        congenital_neck_masses deep_neck_infections dental_disorders diseases_of_the_salivary_glands
        facial_fractures head_and_neck_carcinomas head_and_neck_region jaw_disorders ludwig_angina
        mumps oral_cavity oral_cavity_cancer pharyngeal_cancer skull_base_syndromes
        soft_tissue_injuries_of_the_head_and_neck tongue_conditions
    """,
    "male-reproductive": """
        abnormalities_of_the_male_urethra_and_webbed_penis androgens benign_prostatic_hyperplasia
        carcinoma_of_the_penis disorders_of_the_glans_penis_and_foreskin epididymitis
        erectile_dysfunction male_circumcision male_hypogonadism male_reproductive_organs
        penile_fracture priapism prostate_cancer prostatitis scrotal_abnormalities testicular_torsion
        testicular_tumors
    """,
    "female-reproductive": """
        cervicitis chlamydia_infections development_of_the_reproductive_system
        differences__disorders__of_sex_development family_planning female_sex_hormones
        gonorrhea pelvic_inflammatory_disease teratogenesis
    """,
    "breast": """
        breast_abscess breast_cancer breast_cysts fat_necrosis_of_the_breast fibroadenoma
        fibrocystic_breast_changes galactocele gynecomastia intraductal_papilloma
        lobular_carcinoma_in_situ mammary_duct_ectasia mastalgia mastitis nipple_discharge
        overview_of_common_breast_conditions palpable_breast_mass phyllodes_tumor the_breasts
    """,
    "maternal-fetal": """
        diabetes_mellitus_in_pregnancy gestational_trophoblastic_disease pregnancy_loss
        teratogenesis the_placenta__umbilical_cord__and_amniotic_sac
    """,
    "neonatal": """
        birth_traumas congenital_torch_infections esophageal_atresia
        hemolytic_disease_of_the_fetus_and_newborn hypertrophic_pyloric_stenosis
        necrotizing_enterocolitis neonatal_bacterial_infections neonatal_conjunctivitis
        neonatal_jaundice neonatal_respiratory_distress_syndrome neonatal_resuscitation infant_nutrition_and_breastfeeding
        neural_tube_defects overview_of_neonatal_conditions perinatal_asphyxia_and_hypoxic_ischemic_encephalopathy
        prenatal_and_postnatal_physiology prevention_of_neonatal_group_b_streptococcal_infections
        sudden_infant_death_syndrome the_newborn_infant vitamin_k_deficiency_bleeding_of_the_newborn
    """,
    "development": """
        adolescent_health_care angular_deformities_of_the_lower_extremities autism_spectrum_disorder
        basics_of_embryology birth_traumas child_development_and_milestones chromosomal_abnormalities
        craniosynostosis development_of_the_reproductive_system developmental_dysplasia_of_the_hip
        differences__disorders__of_sex_development down_syndrome embryogenesis
        foot_deformities growth_faltering growing_pains neurodevelopmental_disorders
        overgrowth_syndromes puberty short_stature tall_stature well_child_visits
    """,
    "behavioral": """
        alcohol_intoxication alcohol_withdrawal autism_spectrum_disorder
        major_neurocognitive_disorder narcolepsy opioid_overdose sedative_hypnotic_drugs
        sleep_and_sleep_disorders tobacco_product_use_and_smoking_cessation
    """,
    "infection": """
        acute_bronchitis acute_otitis_media acute_tonsillitis_and_pharyngitis
        anorectal_abscess_and_fistula acute_cholangitis bacterial_conjunctivitis
        bacterial_tracheitis bartholin_gland_cyst_and_abscess brain_abscess breast_abscess
        bronchiolitis cervicitis chronic_suppurative_otitis_media croup
        deep_neck_infections endophthalmitis epididymitis febrile_seizures infectious_tenosynovitis
        impetigo intraabdominal_abscesses keratitis laryngitis ludwig_angina malignant_otitis_externa
        mastitis mastoiditis measles neonatal_conjunctivitis otitis_externa
        pediatric_fever fever_in_infants_____60_days_of_age pneumonia pneumonia_in_children prostatitis pyelonephritis reactive_arthritis
        septic_arthritis sinusitis small_intestinal_bacterial_overgrowth urinary_tract_infections_in_children_and_adolescents
        viral_conjunctivitis vulvovaginitis whipple_disease
    """,
    "oncology": """
        acute_leukemia actinic_keratosis basal_cell_carcinoma benign_bone_tumors
        benign_skin_tumors bone_metastases brain_tumors cardiac_myxoma
        chemotherapeutic_agents chronic_lymphocytic_leukemia chronic_myeloid_leukemia
        cutaneous_squamous_cell_carcinoma fibroadenoma gastrinoma gestational_trophoblastic_disease
        glomus_tumors hodgkin_lymphoma insulinoma intraductal_papilloma juvenile_nasopharyngeal_angiofibroma
        kaposi_sarcoma lobular_carcinoma_in_situ lynch_syndrome malt_lymphoma
        malignant_bone_tumors melanoma meningioma multiple_endocrine_neoplasia multiple_myeloma
        mycosis_fungoides myelodysplastic_syndromes myeloproliferative_neoplasms neoplastic_meningitis
        nephroblastoma neuroblastoma neuroendocrine_neoplasms non_hodgkin_lymphomas
        oncologic_emergencies paraneoplastic_syndromes pheochromocytoma phyllodes_tumor
        pituitary_adenoma polycythemia_vera principles_of_cancer_care radiation_therapy
        retinoblastoma soft_tissue_sarcoma testicular_tumors tumor_markers
    """,
    "acute-care": """
        acute_compartment_syndrome acute_liver_failure acute_limb_ischemia acute_coronary_syndrome
        aortic_dissection brief_resolved_unexplained_event retroperitoneal_hematoma
        ectopic_pregnancy elevated_intracranial_pressure_and_brain_herniation envenomation
        genitourinary_trauma ischemic_stroke neonatal_resuscitation ovarian_torsion
        postpartum_hemorrhage pulmonary_embolism shock splenic_injuries testicular_torsion
        uterine_rupture ventricular_fibrillation ventricular_tachycardia
    """,
    "perioperative": """
        cholecystectomy colonoscopy coronary_artery_bypass_grafting cesarean_delivery
        diagnostic_procedures_in_gynecology male_circumcision
        periprocedural_management_of_oral_anticoagulant_therapy thyroid_surgery transplantation abscess_incision_and_drainage
    """,
    "population": """
        cervical_cancer_screening child_maltreatment epidemiology family_planning
        health_care_system immunization_schedule infection_prevention_and_control
        interpreting_medical_evidence prevention_of_neonatal_group_b_streptococcal_infections
        tobacco_product_use_and_smoking_cessation travel_medicine vaccination well_child_visits
    """,
}

# Narrow cross-specialty routes intentionally omitted by the old subject index.
EXTRA_SUBJECTS = {
    "ent": "croup airway_malacias airway_obstruction",
    "respiratory": "epiglottitis laryngitis obstructive_sleep_apnea pulmonary_edema",
    "pediatrics": "adenoid_hypertrophy autism_spectrum_disorder attention_deficit_hyperactivity_disorder",
    "cardiology": "pulmonary_embolism pulmonary_hypertension_and_cor_pulmonale kawasaki_disease",
    "endocrinology": "diabetes_mellitus_in_pregnancy diabetic_kidney_disease diabetic_retinopathy diabetic_gastroparesis",
    "gastroenterology": "pregnancy_associated_liver_diseases acute_appendicitis",
    "nephrology": "vesicoureteral_reflux renal_cell_carcinoma",
    "neurology": "benign_paroxysmal_positional_vertigo vestibular_neuritis delirium",
    "dermatology": "anogenital_warts drug_hypersensitivity_reactions",
    "infectious-diseases": "croup pneumonia pneumonia_in_children pyelonephritis septic_arthritis sinusitis urinary_tract_infections_in_children_and_adolescents",
    "emergency": "acute_coronary_syndrome ectopic_pregnancy ischemic_stroke postpartum_hemorrhage pulmonary_embolism testicular_torsion",
    "hematology-oncology": "laryngeal_carcinoma oral_cavity_cancer",
}

# Exact diagnosis synonyms only. Avoid substring and distractor matching.
ANSWER_ALIASES = {
    "benign prostatic hypertrophy": "benign_prostatic_hyperplasia",
    "benign paroxysmal positional vertigo": "benign_paroxysmal_positional_vertigo",
    "cervical cancer": "invasive_cervical_cancer",
    "clostridium difficile infection": "clostridioides_difficile_infection",
    "congestive heart failure": "heart_failure",
    "diabetic nephropathy": "diabetic_kidney_disease",
    "epithelial ovarian cancer": "ovarian_cancer",
    "gastroesophageal reflux": "gastroesophageal_reflux_disease",
    "gestational diabetes": "diabetes_mellitus_in_pregnancy",
    "gestational diabetes mellitus": "diabetes_mellitus_in_pregnancy",
    "graves disease": "graves_disease",
    "guillain barre syndrome": "guillain_barre___syndrome",
    "intrauterine growth restriction": "fetal_growth_restriction",
    "iron deficiency anaemia": "iron_deficiency_anemia",
    "kidney stones": "nephrolithiasis",
    "metabolic dysfunction associated steatotic liver disease": "metabolic_dysfunction_associated_steatotic_liver_disease",
    "nonalcoholic fatty liver disease": "metabolic_dysfunction_associated_steatotic_liver_disease",
    "preeclampsia": "hypertensive_pregnancy_disorders",
    "eclampsia": "hypertensive_pregnancy_disorders",
    "uterine fibroids": "uterine_leiomyoma",
    "uterine leiomyomas": "uterine_leiomyoma",
    "viral croup": "croup",
}


def load_json(path):
    with path.open(encoding="utf-8") as source:
        return json.load(source)


def normalize(label):
    label = unicodedata.normalize("NFKD", label.casefold())
    label = "".join(char for char in label if not unicodedata.combining(char))
    return " ".join(re.findall(r"[a-z0-9]+", label.replace("’", "").replace("'", "")))


def classify_topics(catalog, subjects):
    topic_subjects = defaultdict(set)
    for subject in subjects:
        for topic in subject["topics"]:
            topic_subjects[topic].add(subject["id"])
    for subject, topics in EXTRA_SUBJECTS.items():
        for topic in topics.split():
            topic_subjects[topic].add(subject)

    tags = defaultdict(set)
    for system, topics in TOPIC_GROUPS.items():
        for topic in topics.split():
            tags[topic].add(system)
    unknown = (tags.keys() | topic_subjects.keys()) - catalog.keys()
    if unknown:
        raise ValueError(f"Unrecognized topic IDs: {sorted(unknown)}")

    for topic in catalog:
        memberships = topic_subjects[topic]
        systems = tags[topic]
        systems.update(SUBJECT_SYSTEMS[s] for s in memberships if s in SUBJECT_SYSTEMS)
        if "gastroenterology" in memberships and "hepatobiliary" not in systems:
            systems.add("gastrointestinal")
        if "gynecology" in memberships and "breast" not in systems:
            systems.add("female-reproductive")
        if "urology" in memberships and "male-reproductive" not in systems:
            systems.add("renal")
        if "rheumatology" in memberships:
            systems.add("immune")
        if "hematology-oncology" in memberships:
            if any(word in topic.split("_") for word in ("cancer", "carcinoma", "sarcoma", "tumor", "tumors", "oncology")):
                systems.add("oncology")
            if "oncology" not in systems or any(term in topic for term in ("leukemia", "lymphoma", "myelo")):
                systems.add("hematologic")
        if "emergency" in memberships:
            systems.add("acute-care")
        if "anesthesiology" in memberships:
            systems.add("perioperative")
        if "preventive" in memberships:
            systems.add("population")
        if "ent" in memberships and not systems.intersection({"ear", "upper-airway", "head-neck"}):
            systems.update(("ear", "upper-airway", "head-neck"))
        if not systems:
            systems.add("foundations")
        if not memberships:
            raise ValueError(f"Topic without a subject: {topic}")

    for system in ("cardiovascular", "respiratory", "gastrointestinal", "renal", "endocrine", "neurologic"):
        subject = {
            "cardiovascular": "cardiology", "respiratory": "respiratory",
            "gastrointestinal": "gastroenterology", "renal": "nephrology",
            "endocrine": "endocrinology", "neurologic": "neurology",
        }[system]
        for topic in catalog:
            if system in tags[topic] and topic_subjects[topic] == {"basic-sciences"}:
                topic_subjects[topic].add(subject)
    return topic_subjects, tags


def question_links(catalog):
    titles = defaultdict(set)
    for topic, entry in catalog.items():
        titles[normalize(entry["title"])].add(topic)
    answers = {label: next(iter(ids)) for label, ids in titles.items() if len(ids) == 1}
    for label, topic in ANSWER_ALIASES.items():
        if topic not in catalog:
            raise ValueError(f"Unknown answer-alias topic: {topic}")
        answers[label] = topic

    original = defaultdict(set)
    suggestions = defaultdict(set)
    for topic, entry in catalog.items():
        with gzip.open(DIST / "tests" / f"{topic}.json.gz", "rt", encoding="utf-8") as source:
            questions = json.load(source)["questions"]
        if [question["id"] for question in questions] != entry["ids"] or entry["count"] != len(questions):
            raise ValueError(f"Question data does not match catalog order: {topic}")
        if len(set(entry["ids"])) != len(questions):
            raise ValueError(f"Duplicate IDs inside topic: {topic}")
        for question in questions:
            question_id = question["id"]
            original[question_id].add(topic)
            answer = re.sub(r"^[A-Z][.)]\s+", "", question.get("correct_answer") or "", count=1)
            if match := answers.get(normalize(answer)):
                suggestions[question_id].add(match)

    # Repeated copies may disagree on the correct option. Only add an unambiguous
    # target when all matching evidence for this ID points to the same topic.
    links = defaultdict(list)
    for question_id, targets in sorted(suggestions.items()):
        if len(targets) == 1:
            topic = next(iter(targets))
            if topic not in original[question_id]:
                links[topic].append(question_id)
    return links, original


def main():
    catalog = {entry["id"]: entry for entry in load_json(DIST / "catalog.json")}
    subjects = load_json(DIST / "subjects.json")
    memberships, systems = classify_topics(catalog, subjects)
    links, original = question_links(catalog)
    data = {
        "systems": SYSTEMS,
        "subjects": {
            subject["id"]: [topic for topic in catalog if subject["id"] in memberships[topic]]
            for subject in subjects
        },
        "topics": {topic: [system for system in SYSTEMS if system in systems[topic]] for topic in catalog},
        "relatedQuestions": dict(sorted(links.items())),
    }
    (DIST / "taxonomy.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(catalog):,} topics, {len(subjects)} subjects, {len(SYSTEMS)} system groups")
    print(f"{len(original):,} question IDs, {sum(map(len, original.values())):,} original placements")
    print(f"{sum(map(len, links.values())):,} additional question-to-topic links across {len(links)} topics")
    print("Topic counts by system:", dict(Counter(system for tags in systems.values() for system in tags)))


if __name__ == "__main__":
    main()
