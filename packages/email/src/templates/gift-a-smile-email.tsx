import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "react-email";

import { DEFAULT_APP_URL, fonts } from "./theme";

/**
 * Gift a Smile's emails to donors and Fundraiser organisers, in the look of
 * the wishlist on proudindian.ngo: paper page, an ink-lined card with a hard
 * shadow, the delivery-bag drawing on sky, and each wish as its own note.
 * Gmail drops the web fonts and the shadows; the borders and colours carry it.
 */

/** The wishlist's palette from `@proudindian/design`, as hex for email. */
const gift = {
  ink: "#0F1B24",
  marigold: "#F4A62A",
  mute: "#3A4650",
  paper: "#F6F2EA",
  sky: "#4CC0EC",
  skyWash: "#E9F5FA",
  white: "#FFFFFF",
} as const;

const FONT_IMPORT =
  "@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Geist:wght@400;600&display=swap');";

const line = `2px solid ${gift.ink}`;

export interface GiftEmailWish {
  /** The child by age and Neighbourhood only, never by name. */
  child: string;
  item: string;
  price: string;
}

export interface GiftEmailList {
  title: string;
  total?: string;
  wishes: GiftEmailWish[];
}

export interface GiftASmileEmailProps {
  appUrl?: string;
  cta?: { label: string; url: string };
  heading: string;
  lists?: GiftEmailList[];
  /** A small line after the rest, with one link, such as the way out of a later email. */
  note?: { label: string; text: string; url: string };
  paragraphs: string[];
}

function Wish({ wish }: { wish: GiftEmailWish }) {
  return (
    <Section
      style={{
        backgroundColor: gift.white,
        border: line,
        borderRadius: "14px",
        marginBottom: "10px",
        padding: "12px 14px",
      }}
    >
      <Row>
        <Column style={{ verticalAlign: "middle" }}>
          <Text
            style={{
              color: gift.ink,
              fontSize: "15px",
              fontWeight: 600,
              lineHeight: "21px",
              margin: 0,
            }}
          >
            {wish.item}
          </Text>
          <Text
            style={{
              color: gift.mute,
              fontSize: "13px",
              lineHeight: "19px",
              margin: "2px 0 0",
            }}
          >
            {wish.child}
          </Text>
        </Column>
        <Column align="right" style={{ verticalAlign: "middle", width: "1%" }}>
          <Text
            style={{
              backgroundColor: gift.sky,
              border: `1.5px solid ${gift.ink}`,
              borderRadius: "8px",
              color: gift.ink,
              fontSize: "14px",
              fontWeight: 600,
              lineHeight: "20px",
              margin: 0,
              padding: "3px 9px",
              whiteSpace: "nowrap",
            }}
          >
            {wish.price}
          </Text>
        </Column>
      </Row>
    </Section>
  );
}

function WishList({ list }: { list: GiftEmailList }) {
  return (
    <Section style={{ marginTop: "22px" }}>
      <Text
        style={{
          color: gift.ink,
          fontSize: "13px",
          fontWeight: 600,
          letterSpacing: "0.04em",
          lineHeight: "18px",
          margin: "0 0 10px",
          textTransform: "uppercase",
        }}
      >
        {list.title}
      </Text>
      {list.wishes.map((wish, index) => (
        // Two wishes can read the same: same item, age and Neighbourhood.
        <Wish key={`${index}-${wish.item}`} wish={wish} />
      ))}
      {list.total ? (
        <Row>
          <Column>
            <Text
              style={{ color: gift.mute, fontSize: "14px", margin: "4px 0 0" }}
            >
              Total
            </Text>
          </Column>
          <Column align="right">
            <Text
              style={{
                color: gift.ink,
                fontSize: "16px",
                fontWeight: 600,
                margin: "4px 0 0",
              }}
            >
              {list.total}
            </Text>
          </Column>
        </Row>
      ) : null}
    </Section>
  );
}

export default function GiftASmileEmail({
  appUrl = DEFAULT_APP_URL,
  cta,
  heading,
  lists = [],
  note,
  paragraphs,
}: GiftASmileEmailProps) {
  return (
    <Html lang="en">
      <Head>
        <meta content="light" name="color-scheme" />
        <meta content="light" name="supported-color-schemes" />
        <style>{FONT_IMPORT}</style>
      </Head>
      <Preview>{paragraphs[0] ?? heading}</Preview>
      <Body
        style={{
          backgroundColor: gift.paper,
          color: gift.ink,
          fontFamily: fonts.sans,
          margin: 0,
          padding: 0,
        }}
      >
        <Container
          style={{ margin: "0 auto", maxWidth: "560px", padding: "28px 16px" }}
        >
          <Section style={{ padding: "0 4px 18px" }}>
            <Img
              alt="Proud Indian"
              height="28"
              src={`${appUrl}/email-logo.png`}
              width="176"
            />
          </Section>
          <Section
            style={{
              backgroundColor: gift.white,
              border: line,
              borderRadius: "22px",
              boxShadow: `6px 6px 0 ${gift.ink}`,
              overflow: "hidden",
            }}
          >
            <Section
              style={{
                backgroundColor: gift.sky,
                borderBottom: line,
                padding: "20px 20px 0",
              }}
            >
              <Img
                alt=""
                src={`${appUrl}/email/gift-a-smile.png`}
                style={{ display: "block", height: "auto", width: "100%" }}
                width="520"
              />
            </Section>
            <Section style={{ padding: "26px 26px 28px" }}>
              <Text
                style={{
                  backgroundColor: gift.marigold,
                  border: `1.5px solid ${gift.ink}`,
                  borderRadius: "999px",
                  color: gift.ink,
                  display: "inline-block",
                  fontSize: "13px",
                  fontWeight: 600,
                  lineHeight: "18px",
                  margin: "0 0 14px",
                  padding: "3px 12px",
                }}
              >
                Gift a Smile
              </Text>
              <Heading
                as="h1"
                style={{
                  color: gift.ink,
                  fontFamily: fonts.display,
                  fontSize: "30px",
                  fontWeight: 800,
                  letterSpacing: "-0.02em",
                  lineHeight: "34px",
                  margin: "0 0 14px",
                }}
              >
                {heading}
              </Heading>
              {paragraphs.map((text) => (
                <Text
                  key={text}
                  style={{
                    color: gift.ink,
                    fontSize: "16px",
                    lineHeight: "25px",
                    margin: "0 0 12px",
                  }}
                >
                  {text}
                </Text>
              ))}
              {lists.map((list) => (
                <WishList key={list.title} list={list} />
              ))}
              {cta ? (
                <Section style={{ marginTop: "22px" }}>
                  <Button
                    href={cta.url}
                    style={{
                      backgroundColor: gift.marigold,
                      border: line,
                      borderRadius: "999px",
                      boxShadow: `3px 3px 0 ${gift.ink}`,
                      color: gift.ink,
                      fontSize: "15px",
                      fontWeight: 600,
                      padding: "13px 24px",
                    }}
                  >
                    {cta.label}
                  </Button>
                </Section>
              ) : null}
              {note ? (
                <Text
                  style={{
                    backgroundColor: gift.skyWash,
                    borderRadius: "12px",
                    color: gift.mute,
                    fontSize: "14px",
                    lineHeight: "21px",
                    margin: "22px 0 0",
                    padding: "12px 14px",
                  }}
                >
                  {note.text}{" "}
                  <Link
                    href={note.url}
                    style={{ color: gift.ink, textDecoration: "underline" }}
                  >
                    {note.label}
                  </Link>
                </Text>
              ) : null}
            </Section>
          </Section>
          <Text
            style={{
              color: gift.mute,
              fontSize: "12px",
              lineHeight: "18px",
              margin: 0,
              padding: "22px 4px 0",
            }}
          >
            Gift a Smile is Proud Indian's yearly gift drive for the children we
            teach in Bengaluru.{" "}
            <Link
              href="https://proudindian.ngo/gift-a-smile/"
              style={{ color: gift.mute, textDecoration: "underline" }}
            >
              proudindian.ngo/gift-a-smile
            </Link>
          </Text>
          <Text
            style={{
              color: gift.mute,
              fontSize: "12px",
              lineHeight: "18px",
              margin: 0,
              padding: "8px 4px 0",
            }}
          >
            © {new Date().getFullYear()} Proud Indian NGO
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

GiftASmileEmail.PreviewProps = {
  heading: "Thank you. 2 wishes are on the way.",
  lists: [
    {
      title: "Wishes you funded",
      total: "₹1,000.00",
      wishes: [
        {
          child: "An 11-year-old in Kodathi, Bengaluru",
          item: "Remote control car",
          price: "₹400.00",
        },
        {
          child: "A 9-year-old in Bellandur, Bengaluru",
          item: "Cricket bat",
          price: "₹600.00",
        },
      ],
    },
  ],
  note: {
    label: "Tell us here.",
    text: "After the handover we will send you one more note, with group photos of the day. Would you rather not get it?",
    url: "https://dash.proudindian.ngo/api/gift-a-smile/handover-note",
  },
  paragraphs: [
    "We have received ₹1,000.00 for 2 gifts. Our volunteers will buy and hand over each one, with your message on its card.",
  ],
} satisfies GiftASmileEmailProps;
