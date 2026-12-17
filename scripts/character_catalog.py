from __future__ import annotations

from typing import Any

# BodyStyle skeleton rigs and their verified matching animation bundles.
STYLE_RIGS: dict[str, dict[str, Any]] = {
    "ministyle": {
        "rig_bundle": "l_ministyle_avatarcharacter_visual",
        "anim_sources": [
            ("d_13_ea1fb94b", ["Idle", "Walk", "Jog", "Run", "Wings_Glide", "Sitting", "CafeSit"]),
            ("p_assets_avatar_ministyle_animation_tra_0f006618", ["Pochacco_Idle"]),
        ],
    },
    "basicstyle": {
        "rig_bundle": "l_basicstyle_avatarcharacter_visual",
        "anim_sources": [
            ("d_41_654554cd", ["Idle", "Walk", "Jog", "Run", "Wings_Glide", "Sitting", "TurnLeft", "TurnRight"]),
            ("p_assets_avatar_basicstyle_animation_tr_78d2ba88", None),
            ("p_assets_avatar_basicstyle_animation_tr_067fb47d", None),
            ("p_assets_avatar_basicstyle_animation_tr_0a53ad72", None),
            ("p_assets_avatar_basicstyle_animation_tr_29ce1cc9", None),
            ("p_assets_avatar_basicstyle_animation_tr_2f68b016", None),
            ("p_assets_avatar_basicstyle_animation_tr_3648b097", None),
            ("p_assets_avatar_basicstyle_animation_tr_4014261e", None),
            ("p_assets_avatar_basicstyle_animation_tr_48f87306", None),
            ("p_assets_avatar_basicstyle_animation_tr_5466cf38", None),
            ("p_assets_avatar_basicstyle_animation_tr_61ff5351", None),
            ("p_assets_avatar_basicstyle_animation_tr_62ffbd2b", None),
            ("p_assets_avatar_basicstyle_animation_tr_6eef2ee3", None),
            ("p_assets_avatar_basicstyle_animation_tr_6ff3fbab", None),
            ("p_assets_avatar_basicstyle_animation_tr_70ab43bf", None),
            ("p_assets_avatar_basicstyle_animation_tr_716d7517", None),
            ("p_assets_avatar_basicstyle_animation_tr_7ac087e1", None),
            ("p_assets_avatar_basicstyle_animation_tr_8787300a", None),
            ("p_assets_avatar_basicstyle_animation_tr_9b9e5dca", None),
            ("p_assets_avatar_basicstyle_animation_tr_a412096e", None),
            ("p_assets_avatar_basicstyle_animation_tr_aabc2067", None),
            ("p_assets_avatar_basicstyle_animation_tr_abcedbff", None),
            ("p_assets_avatar_basicstyle_animation_tr_b15fd753", None),
            ("p_assets_avatar_basicstyle_animation_tr_b9a770cf", None),
            ("p_assets_avatar_basicstyle_animation_tr_befb7dd8", None),
            ("p_assets_avatar_basicstyle_animation_tr_cfa02aee", None),
            ("p_assets_avatar_basicstyle_animation_tr_cfd6468b", None),
        ],
        "preferred_extra_clips": [
            "CanCanDance",
            "ClapDance",
            "TeaGarden.FullDance",
            "TeaGarden.Twirl",
            "Scholastic.Cartwheel",
            "SitEating",
        ],
    },
    "chonkstyle": {
        "rig_bundle": "p_assets_avatar_chonkstyle_84222325_11d6f4d4",
        "anim_sources": [
            ("d_9_05666935", ["Idle", "Walk", "Jog", "Wings_Glide", "CafeSit", "PomPomSitSleep"]),
            ("p_assets_avatar_chonkstyle_animation_tr_361e8503", None),
            ("p_assets_avatar_chonkstyle_animation_tr_3fb67aa3", None),
            ("p_assets_avatar_chonkstyle_animation_tr_6dfd696c", None),
            ("p_assets_avatar_chonkstyle_animation_tr_703e9e4e", None),
            ("p_assets_avatar_chonkstyle_animation_tr_a1b2d60f", None),
            ("p_assets_avatar_chonkstyle_animation_tr_aa11ddbb", None),
            ("p_assets_avatar_chonkstyle_animation_tr_bf90a042", None),
            ("p_assets_avatar_chonkstyle_animation_tr_d32cf6fa", None),
            ("p_assets_avatar_chonkstyle_animation_tr_ffe5aa7c", None),
        ],
        "preferred_extra_clips": [
            "Cheerleader_L",
            "Hula_L",
            "JazzHands_L",
            "BlowKiss_L",
            "Cool_L",
            "HighFive_L",
            "Yoga_C",
        ],
    },
    "badtzstyle": {
        "rig_bundle": "l_badtzstyle_avatarcharacter_visual",
        "anim_sources": [
            ("d_7_23165855", ["Idle", "Walk", "Run", "Sitting", "Wings_Glide", "BadtzTitanic"]),
            ("p_assets_avatar_badtzstyle_animation_tr_01219ec3", None),
            ("p_assets_avatar_badtzstyle_animation_tr_40afab8a", None),
            ("p_assets_avatar_badtzstyle_animation_tr_4b1e945b", None),
            ("p_assets_avatar_badtzstyle_animation_tr_5344cc69", None),
            ("p_assets_avatar_badtzstyle_animation_tr_63675de8", None),
            ("p_assets_avatar_badtzstyle_animation_tr_64c6d474", None),
            ("p_assets_avatar_badtzstyle_animation_tr_6e604d85", None),
            ("p_assets_avatar_badtzstyle_animation_tr_6f72d2e4", None),
            ("p_assets_avatar_badtzstyle_animation_tr_6fe5e5ef", None),
            ("p_assets_avatar_badtzstyle_animation_tr_8325d178", None),
            ("p_assets_avatar_badtzstyle_animation_tr_f866faf8", None),
        ],
        "preferred_extra_clips": [
            "BattleIdleFighter",
            "Cheerleader_L",
            "Hula_L",
            "JazzHands_R",
            "JumpPose_L",
            "PromPose_L",
            "Cool_R",
        ],
    },
    "aggretsukostyle": {
        "rig_bundle": "l_aggretsukostyle_avatarcharacter_visual",
        "anim_sources": [
            (
                "d_9_df3558b3",
                [
                    "Idle",
                    "RageHeadShakingRage",
                    "RageHeadScreamSky",
                    "RageHeadScreamDown",
                    "RageBodyPointing",
                    "RageBodyHipShake",
                    "RageBodyKneel",
                ],
            ),
        ],
    },
    "tophatstyle": {
        "rig_bundle": "l_tophatstyle_avatarcharacter_visual",
        "anim_sources": [
            ("d_6_300a4bae", ["Idle", "Walk", "Jog", "Run", "Glide", "CafeSit", "Outro"]),
        ],
    },
    "bigchallengesstyle": {
        "rig_bundle": "l_bigchallengesstyle_avatarcharacter_visual",
        "anim_sources": [
            ("d_4_36970b7f", ["Idle", "Walk", "Jog", "Run", "Sitting", "Glide"]),
        ],
    },
}


# Curated Sanrio character catalog for Hello Kitty Island Adventure (Unity 6 build 1503).
# Each entry specifies either a prefab source (`prefab_bundle`) or modular part specs,
# plus eye/mouth bundles, mount sources, and character-specific animations.
CHARACTER_CATALOG: dict[str, dict[str, Any]] = {
    "cinnamoroll": {
        "display_name": "Cinnamoroll",
        "style": "ministyle",
        "prefab_bundle": "l_magicalgirl_cinnamoroll",
        "prefab_root": "MagicalGirl_Cinnamoroll_Character",
        "exclude_go_substrings": ["MagicalGirl", "GlowBlocker", "VFX", "Gem"],
        "material_overrides": {
            "MiniStyle_BodyShape_Default": ("networkedprototypes", "MiniStyle_BodyShape_Cinnamoroll"),
        },
        "extra_anim_sources": [
            (
                "d_22_bd62c0c0",
                [
                    "Cinnamoroll_Idle",
                    "Cinnamoroll_Wave",
                    "Cinnamoroll_Dance",
                    "Cinnamoroll_Celebrate",
                    "Cinnamoroll_Laugh",
                    "Cinnamoroll_FloatIdle",
                    "Cinnamoroll_FlySlow",
                    "Cinnamoroll_FastFly",
                    "Cinnamoroll_Hula",
                    "Cinnamoroll_Singing",
                    "Cinnamoroll_Eating",
                    "Cinnamoroll_SitIdle",
                    "Cinnamoroll_Sleeping",
                ],
            ),
        ],
    },
    "hellokitty": {
        "display_name": "Hello Kitty",
        "style": "basicstyle",
        "prefab_bundle": "l_magicalgirl_hellokitty",
        "prefab_root": "MagicalGirl_HelloKitty_Character",
        "exclude_go_substrings": ["MagicalGirl", "GlowBlocker", "VFX", "Gem"],
        "character_clips": ["HelloKitty_Idle"],
    },
    "mymelody": {
        "display_name": "My Melody",
        "style": "basicstyle",
        "prefab_bundle": "l_magicalgirl_mymelody",
        "prefab_root": "MagicalGirl_MyMelody_Character",
        "exclude_go_substrings": ["MagicalGirl", "GlowBlocker", "VFX", "Gem"],
        "extra_skinned_parts": [
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Tail_MyMelody", "material_name": "BasicStyle_Tail_MyMelody"},
        ],
        "character_clips": ["MyMelody_Idle"],
    },
    "kuromi": {
        "display_name": "Kuromi",
        "style": "basicstyle",
        "prefab_bundle": "l_magicalgirl_kuromi",
        "prefab_root": "MagicalGirl_Kuromi_Character",
        "exclude_go_substrings": ["MagicalGirl", "GlowBlocker", "VFX", "Gem"],
        "character_clips": ["Kuromi_Idle"],
    },
    "chococat": {
        "display_name": "Chococat",
        "style": "basicstyle",
        "prefab_bundle": "l_magicalgirl_chococat",
        "prefab_root": "MagicalGirl_Chococat_Character",
        "exclude_go_substrings": ["MagicalGirl", "GlowBlocker", "VFX", "Gem"],
        "extra_skinned_parts": [
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Tail_Chococat", "material_name": "BasicStyle_Tail_Chococat"},
        ],
    },
    "pompompurin": {
        "display_name": "Pompompurin",
        "style": "chonkstyle",
        "head_def_bundle": "l_chonkstyle_head_pompompurin",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "ChonkStyle_BodyShape_Pompompurin", "material_name": "ChonkStyle_BodyShape_Pompompurin"},
            {"part_name": "head", "bundle": "l_chonkstyle_head_pompompurin", "mesh_name": "ChonkStyle_Head_Pompompurin"},
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "ChonkStyle_Tail_Pompompurin", "material_name": "ChonkStyle_Tail_Pompompurin"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_pompompurin",
        "eye_tex_bundle": "l_shared_eyeplatetexture_pompompurin",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_pompompurin",
        "mouth_tex_bundle": "l_shared_mouthplatetexture_pompompurin",
    },
    "keroppi": {
        "display_name": "Keroppi",
        "style": "ministyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "MiniStyle_Head_Keroppi",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "MiniStyle_BodyShape_Keroppi", "material_name": "MiniStyle_BodyShape_Keroppi"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "MiniStyle_Head_Keroppi", "material_name": "MiniStyle_Head_Keroppi"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_keroppi",
        "eye_tex_bundle": "l_shared_eyeplatetexture_keroppi",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_keroppi",
        "mouth_tex_bundle": "l_shared_mouthplatetexture_keroppi",
    },
    "pochacco": {
        "display_name": "Pochacco",
        "style": "ministyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "MiniStyle_Head_Pochacco",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "MiniStyle_BodyShape_Default", "material_name": "MiniStyle_BodyShape_Pochacco"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "MiniStyle_Head_Pochacco", "material_name": "MiniStyle_Head_Pochacco"},
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "MiniStyle_Tail_Pochacco", "material_name": "MiniStyle_Tail_Pochacco"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_pochacco",
        "eye_tex_bundle": "l_shared_eyeplatetexture_pochacco",
    },
    "tuxedosam": {
        "display_name": "Tuxedosam",
        "style": "chonkstyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "ChonkStyle_Head_TuxedoSam",
        "skinned_parts": [
            {"part_name": "body", "bundle": "l_chonkstyle_bodyshape_tuxedosam", "mesh_name": "ChonkStyle_BodyShape_TuxedoSam"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "ChonkStyle_Head_TuxedoSam", "material_name": "ChonkStyle_Head_TuxedoSam"},
            {"part_name": "vest", "bundle": "definitions", "mesh_name": "ChonkStyle_Shirt_TuxedoSamVest"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_tuxedosam",
        "eye_tex_bundle": "l_shared_eyeplatetexture_tuxedosam",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_tuxedosam",
    },
    "hangyodon": {
        "display_name": "Hangyodon",
        "style": "chonkstyle",
        "head_def_bundle": "l_chonkstyle_head_hangyodon",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "ChonkStyle_BodyShape_Hangyodon", "material_name": "ChonkStyle_BodyShape_Hangyodon"},
            {"part_name": "head", "bundle": "l_chonkstyle_head_hangyodon", "mesh_name": "ChonkStyle_Head_Hangyodon"},
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "ChonkStyle_Tail_Hangyodon", "material_name": "ChonkStyle_Tail_Hangyodon"},
            {"part_name": "jacket", "bundle": "definitions", "mesh_name": "ChonkStyle_Shirt_HangyodonJacket"},
            {"part_name": "pants", "bundle": "definitions", "mesh_name": "ChonkStyle_Pants_HangyodonKhakis"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_hangyodon",
        "eye_tex_bundle": "l_shared_eyeplatetexture_hangyodon",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_hangyodon",
    },
    "pekkle": {
        "display_name": "Pekkle",
        "style": "ministyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "MiniStyle_Head_Pekkle",
        "skinned_parts": [
            {"part_name": "body", "bundle": "l_ministyle_bodyshape_pekkle", "mesh_name": "MiniStyle_BodyShape_Pekkle"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "MiniStyle_Head_Pekkle", "material_name": "MiniStyle_Head_Pekkle"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_pekkle",
        "eye_tex_bundle": "l_shared_eyeplatetexture_pekkle",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_pekkle",
    },
    "badtzmaru": {
        "display_name": "Badtz-Maru",
        "style": "badtzstyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "BadtzStyle_Head_Badtz",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "BadtzStyle_BodyShape_Badtz", "material_name": "BadtzStyle_BodyShape_Badtz"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "BadtzStyle_Head_Badtz", "material_name": "BadtzStyle_Head_Badtz"},
            {"part_name": "trunks", "bundle": "definitions", "mesh_name": "BadtzStyle_Pants_Trunks"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_badtz",
        "eye_tex_bundle": "l_shared_eyeplatetexture_badtz",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_badtz",
    },
    "retsuko": {
        "display_name": "Retsuko",
        "style": "basicstyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "BasicStyle_Head_Retsuko",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_BodyShape_Retsuko", "material_name": "BasicStyle_BodyShape_Retsuko"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Head_Retsuko", "material_name": "BasicStyle_Head_Retsuko"},
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Tail_Retsuko", "material_name": "BasicStyle_Tail_Retsuko"},
            {"part_name": "outfit", "bundle": "definitions", "mesh_name": "BasicStyle_FullBody_RetsukoVacation"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_retsuko",
        "eye_tex_bundle": "l_shared_eyeplatetexture_retsuko",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_retsuko",
        "mouth_tex_bundle": "l_shared_mouthplatetexture_retsuko",
    },
    "aggretsuko": {
        "display_name": "Aggretsuko (Metal Mode)",
        "style": "aggretsukostyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "AggretsukoStyle_Head_Aggretsuko",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_BodyShape_Aggretsuko", "material_name": "AggretsukoStyle_BodyShape_Aggretsuko"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "AggretsukoStyle_Head_Aggretsuko", "material_name": "AggretsukoStyle_Head_Aggretsuko"},
            {"part_name": "tail", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Tail_Aggretsuko", "material_name": "AggretsukoStyle_Tail_Aggretsuko"},
            {"part_name": "shirt", "bundle": "networkedprototypes", "mesh_name": "AggretsukoStyle_Shirt_AggretsukoConcert", "material_name": "AggretsukoStyle_Shirt_AggretsukoConcert"},
            {"part_name": "pants", "bundle": "networkedprototypes", "mesh_name": "AggretsukoStyle_Pants_AggretsukoConcert", "material_name": "AggretsukoStyle_Pants_AggretsukoConcert"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_aggretsuko",
        "eye_tex_bundle": "l_shared_eyeplatetexture_aggretsuko",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_aggretsuko",
    },
    "kiki": {
        "display_name": "Kiki",
        "style": "basicstyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "BasicStyle_Head_Kiki",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_BodyShape_KikiLala", "material_name": "BasicStyle_BodyShape_KikiLala"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Head_Kiki", "material_name": "BasicStyle_Head_Kiki"},
            {"part_name": "star", "bundle": "definitions", "mesh_name": "BasicStyle_BodyAccessory_KikiStar"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_kikilala",
        "eye_tex_bundle": "l_shared_eyeplatetexture_kikilala",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_kikilala",
        "mouth_tex_bundle": "l_shared_mouthplatetexture_kikilala",
    },
    "lala": {
        "display_name": "Lala",
        "style": "basicstyle",
        "head_def_bundle": "networkedprototypes",
        "head_def_name": "BasicStyle_Head_Lala",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_BodyShape_KikiLala", "material_name": "BasicStyle_BodyShape_KikiLala"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "BasicStyle_Head_Lala", "material_name": "BasicStyle_Head_Lala"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_kikilala",
        "eye_tex_bundle": "l_shared_eyeplatetexture_kikilala",
        "mouth_mesh_bundle": "l_shared_mouthmeshset_kikilala",
        "mouth_tex_bundle": "l_shared_mouthplatetexture_kikilala",
    },
    "tophat": {
        "display_name": "TOPHAT",
        "style": "tophatstyle",
        "skinned_parts": [
            {"part_name": "body", "bundle": "networkedprototypes", "mesh_name": "TophatStyle_BodyShape_Default", "material_name": "TophatStyle_BodyShape_Default"},
            {"part_name": "head", "bundle": "networkedprototypes", "mesh_name": "TophatStyle_Head_Default", "material_name": "TophatStyle_BodyShape_Default"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_tophat",
        "eye_tex_bundle": "l_shared_eyeplatetexture_tophat",
    },
    "bigchallenges": {
        "display_name": "Big Challenges",
        "style": "bigchallengesstyle",
        "skinned_parts": [
            {"part_name": "body", "bundle": "l_bigchallengesstyle_bodyshape_default", "mesh_name": "BigChallengesStyle_BodyShape_Default"},
        ],
        "eye_mesh_bundle": "l_shared_eyemeshset_bigchallenges",
        "eye_tex_bundle": "l_shared_eyeplatetexture_bigchallenges",
    },
    "cogimyun": {
        "display_name": "Cogimyun",
        "style": "chonkstyle",
        "prefab_bundle": "l_magicalgirl_cogimyun1",
        "prefab_root": "MagicalGirl_Cogimyun1_Character",
        "exclude_go_substrings": ["GlowBlocker", "VFX", "Gem"],
    },
}

ALIASES: dict[str, str] = {
    "hello_kitty": "hellokitty",
    "hello-kitty": "hellokitty",
    "kitty": "hellokitty",
    "my_melody": "mymelody",
    "my-melody": "mymelody",
    "melody": "mymelody",
    "badtz": "badtzmaru",
    "badtz_maru": "badtzmaru",
    "badtz-maru": "badtzmaru",
    "tuxedo_sam": "tuxedosam",
    "tuxedo-sam": "tuxedosam",
    "big_challenges": "bigchallenges",
    "big-challenges": "bigchallenges",
    "pompom": "pompompurin",
    "cinna": "cinnamoroll",
}


def resolve_catalog_key(name: str) -> str | None:
    key = name.strip().lower().replace(" ", "")
    if key in CHARACTER_CATALOG:
        return key
    key_under = name.strip().lower().replace(" ", "_")
    if key_under in ALIASES:
        return ALIASES[key_under]
    if key in ALIASES:
        return ALIASES[key]
    return None
