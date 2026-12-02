#!/usr/bin/env python3
"""Build the Library paths from reviewed folders and the local question catalog."""
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
DIST = SCRIPTS.parent / "dist"

# Exact topic equivalents when the local question bank uses an older title.
ALIASES = {
    "benign_breast_conditions": "overview_of_common_breast_conditions",
    "benign_tumors_of_the_endometrium": "benign_and_premalignant_lesions_of_the_endometrium",
    "cardiopulmonary_resuscitation": "cardiac_arrest_and_cardiopulmonary_resuscitation",
    "disorders_of_sex_development": "differences__disorders__of_sex_development",
    "disruptive_impulse_control_and_conduct_disorders": "impulse_and_conduct_disorders",
    "gestational_diabetes_mellitus": "diabetes_mellitus_in_pregnancy",
    "human_immunodeficiency_virus": "human_immunodeficiency_virus_infection",
    "family_planning_and_emergency_contraception": "family_planning",
    "gastroesophageal_reflux_disease_in_children": "gastroesophageal_reflux_in_children",
    "gynecologic_and_obstetric_history_and_physical_examination": "ob_gyn__history_and_physical_examination",
    "interstitial_lung_disease": "interstitial_lung_diseases",
    "intrauterine_growth_restriction": "fetal_growth_restriction",
    "multiple_pregnancy": "multifetal_gestation",
    "postpartum_period": "postpartum_care",
    "primary_malignant_bone_tumors": "malignant_bone_tumors",
    "respiratory_failure": "respiratory_failure_and_arrest",
    "seizure_disorders": "seizures_and_epilepsy",
    "stress_incontinence": "stress_urinary_incontinence",
    "tinea_versicolor": "pityriasis_versicolor",
    "unilateral_cervical_lymphadenopathy": "cervical_lymphadenopathy",
    "wilms_tumor": "nephroblastoma",
}

# Observed titles whose spelling differs from the sentence-cased lookup key.
REFERENCE_SPELLINGS = """
Ménière disease
Work-related conditions
Miscellaneous ear, nose, and throat disorders
The placenta, umbilical cord, and amniotic sac
Intra-amniotic infection
Pregnancy-associated liver diseases
High-risk pregnancies
Late-term and postterm pregnancy
Congenital TORCH infections
Perinatal asphyxia and hypoxic-ischemic encephalopathy
Age-related macular degeneration
Pediatrics: history and physical examination
Prevention of neonatal Group B streptococcal infections
Fever in infants ≤ 60 days of age
Vitamin K deficiency bleeding of the newborn
Intestinal malrotation, midgut volvulus, and gastric volvulus
Bladder exstrophy, abnormalities of the male urethra, and webbed penis
Ehlers-Danlos syndrome and Marfan syndrome
McCune-Albright syndrome
Well-child visits
Protein-energy malnutrition
Long QT syndrome
Asthma in children ≤ 5 years of age
Hepatitis A
Hepatitis B
Hepatitis C
Von Willebrand disease
Glucose-6-phosphate dehydrogenase deficiency
IgA vasculitis
IgA nephropathy
Legg-Calvé-Perthes disease
Osgood-Schlatter disease
Parvovirus B19 infections
Guillain-Barré syndrome
Tension-type headache
Disruptive, impulse-control, and conduct disorders
Substance-related and addictive disorders
ECG
NSAID hypersensitivity
Second-line lipid-lowering agents
Renin-angiotensin-aldosterone system inhibitors
Chest x-ray
Acid-base disorders
Exercise-induced bronchoconstriction
Alpha-1 antitrypsin deficiency
Asbestos-related diseases
Legionnaires' disease
Beta-2 adrenergic agonists
Wilms tumor
"""

FOUNDATIONAL_SYSTEMS = [
    ("General principles of foundational science", "foundations"),
    ("Human development", "development neonatal"),
    ("Immune system", "immune"),
    ("Blood and lymphoreticular system", "hematologic"),
    ("Psychiatry and behavorial sciences", "behavioral"),
    ("Nervous system and special senses", "neurologic eye ear upper-airway head-neck"),
    ("Skin and subcutaneous tissue", "integumentary"),
    ("Musculoskeletal system", "musculoskeletal"),
    ("Cardiovascular system", "cardiovascular"),
    ("Respiratory system", "respiratory"),
    ("Gastrointestinal system and nutrition", "gastrointestinal hepatobiliary"),
    ("Renal and urinary system", "renal"),
    ("Pregnancy, childbirth, and the puerperium", "maternal-fetal"),
    ("Female and transgender reproductive system and breast", "female-reproductive breast"),
    ("Male and transgender reproductive system", "male-reproductive"),
    ("Endocrine system", "endocrine"),
    ("Multisystem processes and disorders", "acute-care perioperative infection oncology"),
]


def read_json(file):
    return json.loads((DIST / file).read_text(encoding="utf-8"))


def slug(title):
    decomposed = unicodedata.normalize("NFKD", title.casefold())
    plain = "".join(char for char in decomposed if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", "_", plain.replace("’", "").replace("'", "")).strip("_")


def read_reference():
    reference = {}
    for row in (SCRIPTS / "library-reference.txt").read_text(encoding="utf-8").splitlines():
        if row.startswith("["):
            entries = reference[row[1:-1]] = []
        elif row:
            title, ids = row.split("|", 1)
            entries.append((title, ids.split()))
    return reference


def folder(title, topics=(), children=()):
    return {
        "id": slug(title).replace("_", "-"),
        "title": title,
        "topics": list(dict.fromkeys(topics)),
        "children": [child for child in children if child["topics"] or child["children"]],
    }


def topic_ids(node):
    return set(node["topics"]).union(*(topic_ids(child) for child in node["children"]))


def build_library(catalog, taxonomy, category_data, reference):
    possible_ids = defaultdict(set)
    for topic, entry in catalog.items():
        for name in (topic, entry["title"]):
            possible_ids[slug(name)].add(topic)
    matches = {name: next(iter(ids)) for name, ids in possible_ids.items() if len(ids) == 1}
    matches.update({label: topic for label, topic in ALIASES.items() if topic in catalog})
    spellings = {slug(title): title for title in REFERENCE_SPELLINGS.strip().splitlines()}
    display_names = {}

    def named_titles(names):
        return [matches[name] for name in names if name in matches]

    def reviewed(title, key):
        for _, names in reference[key]:
            for name in names:
                if name in matches:
                    display_names.setdefault(matches[name], spellings.get(name, name.replace("_", " ").capitalize()))
        return folder(title, children=[
            folder(label, named_titles(names)) for label, names in reference[key]
        ])

    def mapped(title, *subjects):
        groups = {}
        for subject in subjects:
            for group in category_data[subject]:
                groups.setdefault(group["title"], []).extend(group["topics"])
        return folder(title, children=[folder(label, ids) for label, ids in groups.items()])

    def direct(title, names):
        return folder(title, named_titles(names.split()))

    basic_topics = taxonomy["subjects"]["basic-sciences"]
    basic_categories = {group["title"]: group["topics"] for group in category_data["basic-sciences"]}
    combined_anatomy = basic_categories["Anatomy and physiology"] + basic_categories["Cell biology and histology"]
    basic_discipline = folder("By discipline", children=[
        folder("Anatomy, histology, and embryology", combined_anatomy + named_titles(["basics_of_embryology", "embryogenesis"])),
        folder("Biochemistry", basic_categories["Biochemistry and molecular biology"]),
        folder("Genetics", basic_categories["Embryology and genetics"]),
        folder("Physiology", [topic for topic in combined_anatomy if "physiolog" in topic or "potentials" in topic or "reflex" in topic]),
        folder("Immunology", [topic for topic in basic_topics if "immune" in taxonomy["topics"][topic]]),
        folder("Microbiology", [topic for topic in basic_topics if "infection" in taxonomy["topics"][topic]]),
        folder("Pathology", basic_categories["Pathology and diagnostic methods"]),
        folder("Pharmacology", basic_categories["Pharmacology"]),
        direct("Behavioral sciences", "mental_status_examination psychotherapy_and_defense_mechanisms"),
        direct("Social sciences", "health_care_system patient_communication_and_counseling"),
        direct("Biostatistics and epidemiology", "statistical_analysis_of_data epidemiology population_health interpreting_medical_evidence"),
    ])
    basic_systems = folder("By system", children=[
        folder(label, [topic for topic in basic_topics if set(ids.split()).intersection(taxonomy["topics"][topic])])
        for label, ids in FOUNDATIONAL_SYSTEMS
    ])
    basic_systems["children"].extend([
        direct("Biostatistics and epidemiology", "statistical_analysis_of_data epidemiology population_health interpreting_medical_evidence"),
        direct("Social sciences", "health_care_system patient_communication_and_counseling"),
    ])

    internal = [
        direct("Basics of internal medicine", "medical_history laboratory_medicine adult_health_maintenance managing_chronic_conditions"),
        reviewed("Cardiology and angiology", "cardiology"),
        reviewed("Pulmonology", "respiratory"),
        mapped("Gastroenterology", "gastroenterology"),
        mapped("Nephrology", "nephrology"),
        mapped("Endocrinology", "endocrinology"),
        mapped("Rheumatology and immunology", "rheumatology", "immunology"),
        mapped("Hematology and oncology", "hematology-oncology"),
        mapped("Infectious diseases", "infectious-diseases"),
    ]
    surgery = mapped("Surgery", "surgery")
    trauma_folder = next(group for group in surgery["children"] if group["title"] == "Trauma and orthopedic surgery")
    trauma_folder["children"] = mapped("Orthopedics", "orthopedics")["children"]
    clinical = [
        folder("Internal medicine", children=internal),
        surgery,
        reviewed("Pediatrics", "pediatrics"),
        reviewed("Obstetrics/gynecology", "ob-gyn"),
        mapped("Neurology", "neurology"),
        mapped("Psychiatry", "psychiatry"),
        mapped("Family medicine", "preventive"),
        mapped("Emergency medicine", "emergency"),
        mapped("Anesthesiology", "anesthesiology"),
        reviewed("Ophthalmology", "ophthalmology"),
        reviewed("Ear, nose, and throat", "ent"),
        mapped("Dermatology", "dermatology"),
        mapped("Urology", "urology"),
        direct("Radiology", "bone_scan chest_x_ray adrenal_incidentaloma ultrasound point_of_care_ultrasound radiography computed_tomography magnetic_resonance_imaging radiation_therapy"),
        folder("Pharmacology", basic_categories["Pharmacology"]),
        folder("Genetics", basic_categories["Embryology and genetics"]),
        direct("Epidemiology and biostatistics", "statistical_analysis_of_data epidemiology population_health interpreting_medical_evidence"),
        direct("Legal medicine and professionalism", "health_care_system principles_of_medical_law_and_ethics capacity_competence_and_consent ethics_of_communicating_medical_information medical_professionalism_and_codes_of_conduct challenging_clinical_and_ethical_scenarios patient_safety quality_improvement patient_communication_and_counseling overview_of_palliative_medicine goals_of_care grief_and_end_of_life_counseling death suicide approach_to_the_agitated_or_violent_patient sexual_violence intimate_partner_violence older_adult_abuse child_maltreatment human_trafficking"),
    ]
    skills = [
        direct("Undifferentiated symptoms and clinical problems", "fever acute_abdomen chest_pain dyspnea headache hematuria malaise_and_fatigue pelvic_pain rash syncope"),
        folder("Procedures", [topic for topic in catalog if re.search(r"(placement|catheterization|puncture|drainage|pericardiocentesis|paracentesis|closure_techniques)$", topic)]),
        folder("History and physical examination", [topic for topic in catalog if topic.endswith("_examination") or topic == "medical_history"]),
    ]
    roots = [
        folder("Basic sciences", children=[basic_discipline, basic_systems]),
        folder("Clinical skills", children=skills),
        folder("Clinical knowledge", named_titles(["important_risk_factors_for_medical_conditions"]), clinical),
        folder("Osteopathic medicine", basic_categories["Osteopathic medicine"]),
        direct("On-call survival guide", "dehydration_and_hypovolemia electrolyte_repletion intravenous_fluid_therapy goals_of_care death"),
        folder("Rotation survival guide", children=[skills[-1], direct("Clerkships", "clerkship_guide")]),
        direct("Transition to residency", "daily_life_of_the_intern navigating_stressful_situations_in_residency life_outside_of_the_hospital"),
    ]
    # Keep locally indexed topics reachable even when a matching reference
    # article or exact folder placement has not been identified.
    placed = set().union(*(topic_ids(root) for root in roots))
    roots.append(folder("Additional bank topics", [topic for topic in catalog if topic not in placed]))
    return roots, display_names


def validate(nodes, catalog):
    assert len({node["id"] for node in nodes}) == len(nodes), "Duplicate sibling folder IDs"
    for node in nodes:
        assert set(node["topics"]) <= catalog.keys()
        validate(node["children"], catalog)


def main():
    catalog = {entry["id"]: entry for entry in read_json("catalog.json")}
    taxonomy = read_json("taxonomy.json")
    roots, display_names = build_library(catalog, taxonomy, read_json("categories.json"), read_reference())
    validate(roots, catalog)
    assert set().union(*(topic_ids(root) for root in roots)) == catalog.keys()
    data = {"folders": roots, "displayNames": display_names}
    (DIST / "library.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(catalog):,} topics across Library paths; {len(roots[-1]['topics'])} in Additional bank topics")


if __name__ == "__main__":
    main()
